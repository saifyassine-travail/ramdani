<?php

namespace Tests\Feature;

use App\Exceptions\PatientSummary\InvalidSummaryResponseException;
use App\Exceptions\PatientSummary\SummaryServiceUnavailableException;
use App\Services\PatientSummary\DjangoSummaryClient;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;
use Tests\TestCase;

class DjangoSummaryClientTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // Circuit breaker state is cache-backed and must never leak
        // between tests regardless of how the test app instance is
        // reused.
        Cache::flush();

        Sleep::fake();

        Config::set('services.django_ai', [
            'base_uri' => 'https://django-ai.test',
            'api_key' => 'test-shared-secret',
            'timeout' => 25,
            'connect_timeout' => 5,
        ]);
    }

    private function anonymizedPayload(): array
    {
        return [
            'patient' => ['patient_ref' => 'a1b2c3d4e5f60718', 'age' => 34],
            'consultations' => [['date' => '2026-05-10', 'type' => 'Consultation']],
        ];
    }

    private function successBody(): array
    {
        return [
            'request_id' => 'placeholder',
            'status' => 'success',
            'summary' => ['overview' => 'RAS', 'key_points' => []],
            'meta' => ['provider' => 'ollama', 'model' => 'llama3'],
            'disclaimer' => 'Résumé généré par IA...',
        ];
    }

    public function test_it_sends_the_wrapped_payload_with_the_correct_headers(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        (new DjangoSummaryClient())->summarize($this->anonymizedPayload(), ['language' => 'fr']);

        Http::assertSent(function ($request) {
            return $request->url() === 'https://django-ai.test/api/v1/summarize/'
                && $request->hasHeader('X-API-Key', 'test-shared-secret')
                && $request->hasHeader('X-Request-Id')
                && $request['patient']['patient_ref'] === 'a1b2c3d4e5f60718'
                && $request['consultations'][0]['date'] === '2026-05-10'
                && $request['options']['language'] === 'fr';
        });
    }

    public function test_the_x_request_id_header_matches_the_request_id_in_the_body(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        (new DjangoSummaryClient())->summarize($this->anonymizedPayload());

        Http::assertSent(function ($request) {
            return $request->header('X-Request-Id')[0] === $request['request_id'];
        });
    }

    public function test_an_externally_supplied_request_id_is_used_instead_of_a_generated_one(): void
    {
        // A caller (PatientSummaryService, étape 15) needs to know the
        // request_id ahead of time so it can log the same id it sent
        // to Django, for correlation — even on a failure where
        // Django's own echoed request_id is never received.
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        (new DjangoSummaryClient())->summarize($this->anonymizedPayload(), [], 'caller-supplied-id-123');

        Http::assertSent(function ($request) {
            return $request->header('X-Request-Id')[0] === 'caller-supplied-id-123'
                && $request['request_id'] === 'caller-supplied-id-123';
        });
    }

    public function test_options_default_to_french_and_medium_detail_when_not_provided(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        (new DjangoSummaryClient())->summarize($this->anonymizedPayload());

        Http::assertSent(fn ($request) => $request['options'] === ['language' => 'fr', 'detail_level' => 'medium']);
    }

    public function test_it_returns_the_parsed_response_on_success(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $result = (new DjangoSummaryClient())->summarize($this->anonymizedPayload());

        $this->assertSame('success', $result['status']);
        $this->assertSame('RAS', $result['summary']['overview']);
    }

    public function test_it_retries_on_a_5xx_response_and_succeeds_on_the_final_attempt(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::sequence()
            ->push(status: 500)
            ->push(status: 502)
            ->push($this->successBody(), 200),
        ]);

        $result = (new DjangoSummaryClient())->summarize($this->anonymizedPayload());

        $this->assertSame('success', $result['status']);
        Http::assertSentCount(3);
    }

    public function test_it_does_not_retry_on_a_4xx_response(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response(
            ['status' => 'error', 'error' => ['code' => 'PII_DETECTED', 'message' => '...']],
            400
        )]);

        $this->expectException(SummaryServiceUnavailableException::class);

        try {
            (new DjangoSummaryClient())->summarize($this->anonymizedPayload());
        } finally {
            Http::assertSentCount(1);
        }
    }

    public function test_it_throws_service_unavailable_after_exhausting_retries_on_persistent_5xx(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response(status: 503)]);

        $this->expectException(SummaryServiceUnavailableException::class);

        try {
            (new DjangoSummaryClient())->summarize($this->anonymizedPayload());
        } finally {
            Http::assertSentCount(3);
        }
    }

    public function test_it_throws_service_unavailable_on_a_connection_timeout(): void
    {
        Http::fake(['*/api/v1/summarize/' => function () {
            throw new ConnectionException('Connection timed out');
        }]);

        $this->expectException(SummaryServiceUnavailableException::class);

        (new DjangoSummaryClient())->summarize($this->anonymizedPayload());
    }

    public function test_it_throws_invalid_summary_response_when_the_body_has_no_summary_key(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response(['status' => 'success'], 200)]);

        $this->expectException(InvalidSummaryResponseException::class);

        (new DjangoSummaryClient())->summarize($this->anonymizedPayload());
    }

    public function test_it_throws_invalid_summary_response_when_the_body_is_not_json(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response('not json at all', 200)]);

        $this->expectException(InvalidSummaryResponseException::class);

        (new DjangoSummaryClient())->summarize($this->anonymizedPayload());
    }

    public function test_no_raw_http_client_exception_ever_escapes_a_persistent_failure(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response(status: 500)]);

        try {
            (new DjangoSummaryClient())->summarize($this->anonymizedPayload());
            $this->fail('Expected an exception to be thrown.');
        } catch (\Throwable $e) {
            $this->assertInstanceOf(SummaryServiceUnavailableException::class, $e);
        }
    }

    public function test_circuit_opens_after_three_consecutive_failed_calls(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response(status: 500)]);
        $client = new DjangoSummaryClient();

        foreach (range(1, 3) as $_) {
            try {
                $client->summarize($this->anonymizedPayload());
            } catch (SummaryServiceUnavailableException) {
                // expected each time
            }
        }

        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);
        $requestsBefore = count(Http::recorded());

        $this->expectException(SummaryServiceUnavailableException::class);

        try {
            $client->summarize($this->anonymizedPayload());
        } finally {
            // The circuit is open: no HTTP request should have been
            // attempted at all for this 4th call.
            $this->assertCount($requestsBefore, Http::recorded());
        }
    }

    public function test_the_failure_counter_resets_after_a_successful_call(): void
    {
        // Http::fake() resolves the FIRST matching stub registered for
        // a URL pattern, not the most recently registered one — calling
        // Http::fake() again mid-test with an overlapping pattern does
        // NOT override the earlier one (verified against
        // PendingRequest::buildStubHandler(), which does
        // ->map->__invoke(...)->filter()->first()). A single
        // Http::sequence() queuing every response up front, in the
        // exact order the client will consume them, is the correct way
        // to test a changing response across several calls. Each
        // "logical" failure below consumes 3 queued 500s, since the
        // client internally retries 3 times before giving up.
        $threeServerErrors = array_fill(0, 3, Http::response(status: 500));

        Http::fake(['*/api/v1/summarize/' => Http::sequence(array_merge(
            $threeServerErrors,                    // failure #1
            $threeServerErrors,                    // failure #2 (one short of the threshold)
            [Http::response($this->successBody(), 200)], // success — resets the counter
            $threeServerErrors,                    // failure #3 (post-reset)
            $threeServerErrors,                    // failure #4 (post-reset, still only 2 since the reset)
        ))]);

        $client = new DjangoSummaryClient();

        foreach (range(1, 2) as $_) {
            try {
                $client->summarize($this->anonymizedPayload());
            } catch (SummaryServiceUnavailableException) {
                // expected
            }
        }

        $client->summarize($this->anonymizedPayload()); // success resets the counter

        foreach (range(1, 2) as $_) {
            try {
                $client->summarize($this->anonymizedPayload());
            } catch (SummaryServiceUnavailableException) {
                // expected — still shouldn't reach the 3-failure threshold
            }
        }

        $this->assertNull(Cache::get('django_ai_circuit_open'));
    }
}

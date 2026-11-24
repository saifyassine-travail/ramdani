<?php

namespace Tests\Feature;

use App\Exceptions\PatientSummary\SummaryServiceUnavailableException;
use App\Models\ActivityLog;
use App\Models\Appointment;
use App\Models\Patient;
use App\Models\PatientSummary;
use App\Models\User;
use App\Services\PatientSummary\DjangoSummaryClient;
use App\Services\PatientSummary\MedicalHistoryAggregator;
use App\Services\PatientSummary\MedicalHistoryPreprocessor;
use App\Services\PatientSummary\PatientAnonymizer;
use App\Services\PatientSummary\PatientSummaryPayloadBuilder;
use App\Services\PatientSummary\PatientSummaryService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

class PatientSummaryServiceTest extends TestCase
{
    use RefreshDatabase;

    private PatientSummaryService $service;

    protected function setUp(): void
    {
        parent::setUp();

        // The circuit breaker (DjangoSummaryClient) is cache-backed and
        // must never leak state between tests.
        Cache::flush();

        Config::set('services.django_ai', [
            'base_uri' => 'https://django-ai.test',
            'api_key' => 'test-shared-secret',
            'timeout' => 25,
            'connect_timeout' => 5,
        ]);

        $this->service = new PatientSummaryService(
            new PatientSummaryPayloadBuilder(
                new MedicalHistoryAggregator(),
                new MedicalHistoryPreprocessor(),
                new PatientAnonymizer()
            ),
            new DjangoSummaryClient()
        );
    }

    private function makePatient(array $overrides = []): Patient
    {
        return Patient::create(array_merge([
            'first_name' => 'Test',
            'last_name' => 'Patient',
            'birth_day' => '1990-01-01',
            'gender' => 'Male',
            'CIN' => 'AB' . random_int(100000, 999999),
            'phone_num' => '0600000000',
        ], $overrides));
    }

    private function makeAppointment(Patient $patient, array $overrides = []): Appointment
    {
        return Appointment::create(array_merge([
            'ID_patient' => $patient->ID_patient,
            'appointment_date' => '2026-01-01',
            'type' => 'Consultation',
            'status' => 'Terminé',
            'diagnostic' => 'RAS',
        ], $overrides));
    }

    private function makeUser(array $overrides = []): User
    {
        $attributes = array_merge([
            'name' => 'Dr Test',
            'email' => 'dr' . random_int(100000, 999999) . '@test.local',
            'password' => bcrypt('secret'),
            'role' => 'nurse',
        ], $overrides);

        // 'role' is not mass-assignable (OWASP A04) — assign explicitly
        // after create(), same pattern as SettingsController.
        $role = $attributes['role'];
        unset($attributes['role']);

        $user = User::create($attributes);
        $user->role = $role;
        $user->save();

        return $user;
    }

    private function successBody(): array
    {
        return [
            'request_id' => 'placeholder',
            'status' => 'success',
            'summary' => ['overview' => 'RAS', 'key_points' => []],
            'meta' => [
                'provider' => 'ollama',
                'model' => 'llama3',
                'tokens_prompt' => 100,
                'tokens_completion' => 50,
                'latency_ms' => 1234,
            ],
            'disclaimer' => 'Résumé généré par IA...',
        ];
    }

    public function test_it_calls_django_and_persists_a_completed_row_on_a_cache_miss(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);
        $user = $this->makeUser();

        $summary = $this->service->generate($patient->ID_patient, [], false, $user);

        Http::assertSentCount(1);
        $this->assertSame('completed', $summary->status);
        $this->assertSame('RAS', $summary->summary_json['overview']);
        $this->assertSame('ollama', $summary->provider);
        $this->assertSame('llama3', $summary->model_name);
        $this->assertSame(100, $summary->tokens_prompt);
        $this->assertSame(50, $summary->tokens_completion);
        $this->assertSame(1234, $summary->latency_ms);
        $this->assertSame($user->id, $summary->generated_by);
        $this->assertNotNull($summary->completed_at);
    }

    public function test_a_second_call_with_an_unchanged_dossier_hits_the_cache_and_makes_no_http_call(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        $first = $this->service->generate($patient->ID_patient);
        Http::assertSentCount(1);

        $second = $this->service->generate($patient->ID_patient);

        Http::assertSentCount(1); // still 1 — no new request was sent
        $this->assertSame($first->id, $second->id);
        $this->assertSame(1, PatientSummary::count());
    }

    public function test_force_bypasses_the_cache_and_calls_django_again(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        $first = $this->service->generate($patient->ID_patient);
        Http::assertSentCount(1);

        $second = $this->service->generate($patient->ID_patient, [], true);

        Http::assertSentCount(2);
        $this->assertNotSame($first->id, $second->id);
        $this->assertSame(2, PatientSummary::count());
    }

    public function test_a_new_consultation_invalidates_the_cache_without_needing_force(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient, ['appointment_date' => '2026-01-01']);

        $this->service->generate($patient->ID_patient);
        Http::assertSentCount(1);

        $this->makeAppointment($patient, ['appointment_date' => '2026-02-01', 'diagnostic' => 'Nouvelle consultation']);

        $this->service->generate($patient->ID_patient);

        Http::assertSentCount(2);
    }

    public function test_a_django_failure_is_persisted_as_a_failed_row_and_the_exception_still_propagates(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response(status: 503)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        try {
            $this->service->generate($patient->ID_patient);
            $this->fail('Expected a SummaryServiceUnavailableException.');
        } catch (SummaryServiceUnavailableException) {
            // expected
        }

        $summary = PatientSummary::first();
        $this->assertSame('failed', $summary->status);
        $this->assertSame('SERVICE_UNAVAILABLE', $summary->error_code);
        $this->assertNotNull($summary->error_message);
        $this->assertNotNull($summary->completed_at);
    }

    public function test_a_failed_attempt_is_not_served_from_cache_on_the_next_call(): void
    {
        // A single Http::fake() call, because Http::fake() resolves the
        // FIRST matching stub registered for a URL pattern — calling it
        // again mid-test does not override an earlier one (discovered
        // in étape 11 / DjangoSummaryClientTest). The client retries 3
        // times on a 5xx (design §12), so the first logical failure
        // consumes 3 queued responses.
        Http::fake(['*/api/v1/summarize/' => Http::sequence()
            ->push(status: 503)
            ->push(status: 503)
            ->push(status: 503)
            ->push($this->successBody(), 200),
        ]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        try {
            $this->service->generate($patient->ID_patient);
        } catch (SummaryServiceUnavailableException) {
            // expected
        }

        $summary = $this->service->generate($patient->ID_patient);

        $this->assertSame('completed', $summary->status);
        $this->assertSame(2, PatientSummary::count());
    }

    public function test_a_successful_generation_writes_an_activity_log_without_medical_content(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);
        $user = $this->makeUser();

        $this->service->generate($patient->ID_patient, [], false, $user);

        $log = ActivityLog::where('action', 'ai_summary_generated')->first();

        $this->assertNotNull($log);
        $this->assertSame($user->id, $log->user_id);
        $this->assertSame('Patient', $log->subject_type);
        $this->assertSame((string) $patient->ID_patient, $log->subject_id);
        $this->assertStringNotContainsString('RAS', $log->description);
    }

    public function test_a_failed_generation_does_not_write_an_activity_log(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response(status: 503)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        try {
            $this->service->generate($patient->ID_patient);
        } catch (SummaryServiceUnavailableException) {
            // expected
        }

        $this->assertSame(0, ActivityLog::where('action', 'ai_summary_generated')->count());
    }

    public function test_a_successful_generation_logs_to_the_patient_summary_channel_with_a_correlation_id(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        $events = [];
        Log::channel('patient_summary')->listen(function ($event) use (&$events) { $events[] = $event; });

        $this->service->generate($patient->ID_patient);

        $entry = collect($events)->first();

        $this->assertNotNull($entry, 'Expected a log entry on the patient_summary channel.');
        $this->assertSame('info', $entry->level);
        $this->assertNotEmpty($entry->context['request_id']);
        $this->assertSame('ollama', $entry->context['provider']);
        $this->assertStringNotContainsString('RAS', json_encode($entry->context)); // no summary content ever logged

        // The same request_id sent to Django as X-Request-Id is the one logged.
        Http::assertSent(fn ($request) => $request->header('X-Request-Id')[0] === $entry->context['request_id']);
    }

    public function test_a_failed_generation_logs_an_error_with_the_same_correlation_id_sent_to_django(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response(status: 503)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        $events = [];
        Log::channel('patient_summary')->listen(function ($event) use (&$events) { $events[] = $event; });

        try {
            $this->service->generate($patient->ID_patient);
        } catch (SummaryServiceUnavailableException) {
            // expected
        }

        $entry = collect($events)->first();

        $this->assertNotNull($entry, 'Expected a log entry on the patient_summary channel.');
        $this->assertSame('error', $entry->level);
        $this->assertSame('SERVICE_UNAVAILABLE', $entry->context['error_code']);
        $this->assertNotEmpty($entry->context['request_id']);

        Http::assertSent(fn ($request) => $request->header('X-Request-Id')[0] === $entry->context['request_id']);
    }

    public function test_a_circuit_open_failure_still_logs_with_a_correlation_id_despite_no_http_call(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response(status: 500)]);
        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        // Trip the circuit breaker (3 consecutive failures).
        foreach (range(1, 3) as $_) {
            try {
                $this->service->generate($patient->ID_patient);
            } catch (SummaryServiceUnavailableException) {
                // expected
            }
        }

        $events = [];
        Log::channel('patient_summary')->listen(function ($event) use (&$events) { $events[] = $event; });

        try {
            $this->service->generate($patient->ID_patient); // circuit is open — no HTTP call at all
        } catch (SummaryServiceUnavailableException) {
            // expected
        }

        $entry = collect($events)->first();

        $this->assertNotNull($entry, 'Expected a log entry even when the circuit breaker short-circuits the call.');
        $this->assertNotEmpty($entry->context['request_id']);
    }
}

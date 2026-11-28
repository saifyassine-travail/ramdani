<?php

namespace App\Services\PatientSummary;

use App\Exceptions\PatientSummary\InvalidSummaryResponseException;
use App\Exceptions\PatientSummary\SummaryServiceUnavailableException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * The only class in this project allowed to talk HTTP to the
 * patient-summary-ai Django microservice. Wraps the anonymized
 * payload (PatientAnonymizer output) into the request envelope Django
 * expects, and translates every network/HTTP failure into one of two
 * business exceptions — callers never see a Guzzle/Http\Client
 * exception.
 *
 * Retry policy (see docs/patient-summary-ai-design.md §12): up to 2
 * retries (3 attempts total), backoff 200ms then 600ms, and ONLY for
 * a connection failure/timeout or a 5xx response — never for a 4xx,
 * which will not fix itself by retrying.
 *
 * Circuit breaker: after 3 consecutive failed summarize() calls
 * within a 60s window, further calls fail immediately (no HTTP
 * request at all) for 30s, to avoid hammering an already-struggling
 * service.
 */
class DjangoSummaryClient
{
    private const CIRCUIT_OPEN_CACHE_KEY = 'django_ai_circuit_open';
    private const FAILURE_COUNT_CACHE_KEY = 'django_ai_consecutive_failures';
    private const FAILURE_WINDOW_SECONDS = 60;
    private const CIRCUIT_OPEN_SECONDS = 30;
    private const FAILURE_THRESHOLD = 3;

    /**
     * @param array $anonymizedPayload The 'payload' produced by
     *        PatientSummaryPayloadBuilder::build() — ['patient' =>
     *        ..., 'consultations' => ...], already PII-free.
     * @param array $options ['language' => 'fr'|'en', 'detail_level' => 'short'|'medium'|'long']
     * @param string|null $requestId Correlation id to send as
     *        X-Request-Id (design §14). Callers that need to log this
     *        id themselves — including on failure, when Django's own
     *        echoed request_id is never received — should generate it
     *        and pass it in (see PatientSummaryService, étape 15) so
     *        the same id appears on both sides of every call,
     *        including the ones that never reach Django at all
     *        (circuit open). Defaults to a fresh UUID when omitted.
     *
     * @throws SummaryServiceUnavailableException
     * @throws InvalidSummaryResponseException
     */
    public function summarize(array $anonymizedPayload, array $options = [], ?string $requestId = null): array
    {
        if (Cache::get(self::CIRCUIT_OPEN_CACHE_KEY)) {
            throw SummaryServiceUnavailableException::circuitOpen();
        }

        $requestId ??= (string) Str::uuid();

        $body = [
            'request_id' => $requestId,
            'options' => array_merge(['language' => 'fr', 'detail_level' => 'medium'], $options),
            'patient' => $anonymizedPayload['patient'] ?? [],
            'consultations' => $anonymizedPayload['consultations'] ?? [],
        ];

        try {
            $response = $this->send($requestId, $body);
        } catch (ConnectionException|RequestException $e) {
            $this->recordFailure();

            throw SummaryServiceUnavailableException::fromThrowable(
                'Le microservice de résumé IA est injoignable ou a échoué de façon répétée.',
                $e
            );
        }

        $this->recordSuccess();

        return $this->parseResponse($response->json());
    }

    /**
     * @throws ConnectionException|RequestException on final failure,
     *         after Laravel's retry() has already exhausted the
     *         applicable attempts internally.
     */
    private function send(string $requestId, array $body)
    {
        $config = config('services.django_ai');

        return Http::baseUrl($config['base_uri'])
            ->withHeaders([
                'X-API-Key' => $config['api_key'],
                'X-Request-Id' => $requestId,
            ])
            ->timeout($config['timeout'])
            ->connectTimeout($config['connect_timeout'])
            // [200, 600]: 2 retries (3 attempts total) by default, backoff
            // 200ms before the 2nd attempt, 600ms before the 3rd — see
            // design §12. Now driven by services.django_ai.retries,
            // because with a slow local LLM each attempt costs a full
            // `timeout`, and 3 of them overran nginx's read timeout.
            // Http::retry() invokes $when even for a non-2xx *response*
            // (via $response->toException()), not only for a thrown
            // connection exception — verified against
            // vendor/laravel/framework's PendingRequest::send() before
            // relying on it here.
            ->retry($this->backoffDelays((int) $config['retries']), 0, function (\Throwable $exception) {
                if ($exception instanceof ConnectionException) {
                    return true;
                }

                return $exception instanceof RequestException && $exception->response->serverError();
            })
            ->post('/api/v1/summarize/', $body);
    }

    /**
     * Backoff delays for N retries: 200ms, 600ms, then 600ms each.
     * An empty array would mean "retry forever" to Http::retry(), so
     * 0 retries is expressed as the single-attempt form instead.
     *
     * @return int|array<int, int>
     */
    private function backoffDelays(int $retries): int|array
    {
        if ($retries < 1) {
            return 1;
        }

        return array_slice([200, 600], 0, $retries)
            + array_fill(0, $retries, 600);
    }

    private function parseResponse(?array $data): array
    {
        if (
            !is_array($data)
            || ($data['status'] ?? null) !== 'success'
            || !isset($data['summary'], $data['meta'])
        ) {
            throw new InvalidSummaryResponseException(
                'La réponse du microservice de résumé IA ne correspond pas au format attendu.'
            );
        }

        return $data;
    }

    private function recordFailure(): void
    {
        $count = (int) Cache::get(self::FAILURE_COUNT_CACHE_KEY, 0) + 1;

        if ($count >= self::FAILURE_THRESHOLD) {
            Cache::put(self::CIRCUIT_OPEN_CACHE_KEY, true, self::CIRCUIT_OPEN_SECONDS);
            Cache::forget(self::FAILURE_COUNT_CACHE_KEY);

            return;
        }

        Cache::put(self::FAILURE_COUNT_CACHE_KEY, $count, self::FAILURE_WINDOW_SECONDS);
    }

    private function recordSuccess(): void
    {
        Cache::forget(self::FAILURE_COUNT_CACHE_KEY);
    }
}

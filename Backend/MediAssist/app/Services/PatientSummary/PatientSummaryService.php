<?php

namespace App\Services\PatientSummary;

use App\Models\PatientSummary;
use App\Models\User;
use App\Services\ActivityLogger;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Single entry point the Controller (étape 13) uses to generate a
 * patient summary. Orchestrates PatientSummaryPayloadBuilder +
 * DjangoSummaryClient, applies the business cache (design §11: a
 * completed row with the same input_hash is reused, no Django call),
 * and persists every attempt — success or failure — as a
 * `patient_summaries` row for audit/history.
 */
class PatientSummaryService
{
    public function __construct(
        private readonly PatientSummaryPayloadBuilder $payloadBuilder,
        private readonly DjangoSummaryClient $djangoClient,
    ) {}

    /**
     * @param array $options ['language' => 'fr'|'en', 'detail_level' => 'short'|'medium'|'long']
     *
     * @throws \App\Exceptions\PatientSummary\IncompleteMedicalRecordException
     * @throws \App\Exceptions\PatientSummary\SummaryServiceUnavailableException
     * @throws \App\Exceptions\PatientSummary\InvalidSummaryResponseException
     */
    public function generate(int $patientId, array $options = [], bool $force = false, ?User $requestedBy = null): PatientSummary
    {
        $requestedBy ??= ActivityLogger::actingUser();

        ['payload' => $payload, 'input_hash' => $inputHash] = $this->payloadBuilder->build($patientId);

        if (!$force) {
            $cached = $this->findCachedSummary($patientId, $inputHash);

            if ($cached) {
                return $cached;
            }
        }

        $summary = PatientSummary::create([
            'ID_patient' => $patientId,
            'input_hash' => $inputHash,
            'status' => 'pending',
            'generated_by' => $requestedBy?->id,
            'requested_at' => now(),
        ]);

        // Generated here (not left to DjangoSummaryClient) and passed
        // through explicitly so the SAME id can be logged below on
        // both the success and failure paths (design §14 log
        // correlation) — including failures that never reach Django
        // at all (circuit breaker open), where Django never gets a
        // chance to echo one back.
        $requestId = (string) Str::uuid();
        $patientRef = $payload['patient']['patient_ref'] ?? null;

        try {
            $response = $this->djangoClient->summarize($payload, $options, $requestId);
        } catch (Throwable $e) {
            $this->markFailed($summary, $e, $requestId, $patientRef);

            throw $e;
        }

        return $this->markCompleted($summary, $response, $requestedBy, $requestId, $patientRef);
    }

    /**
     * Business cache (design §11): the input_hash is a fingerprint of
     * the anonymized medical dossier, so it changes on its own as soon
     * as the dossier changes — no arbitrary TTL needed.
     */
    private function findCachedSummary(int $patientId, string $inputHash): ?PatientSummary
    {
        return PatientSummary::query()
            ->where('ID_patient', $patientId)
            ->where('input_hash', $inputHash)
            ->where('status', 'completed')
            ->latest('completed_at')
            ->first();
    }

    private function markCompleted(PatientSummary $summary, array $response, ?User $requestedBy, string $requestId, ?string $patientRef): PatientSummary
    {
        $meta = $response['meta'] ?? [];

        $summary->fill([
            'status' => 'completed',
            'summary_json' => $response['summary'] ?? null,
            'provider' => $meta['provider'] ?? null,
            'model_name' => $meta['model'] ?? null,
            'tokens_prompt' => $meta['tokens_prompt'] ?? null,
            'tokens_completion' => $meta['tokens_completion'] ?? null,
            'latency_ms' => $meta['latency_ms'] ?? null,
            'completed_at' => now(),
        ])->save();

        // No medical content in the description on purpose (design §13 A09).
        ActivityLogger::log(
            'ai_summary_generated',
            'Résumé IA généré pour le patient.',
            $summary->patient,
            $requestedBy,
        );

        // Design §14: request_id + hashed patient_ref + provider +
        // latency, at 'info' level. Never the summary content, never
        // the raw payload — only metadata already safe to correlate
        // across both services' logs.
        Log::channel('patient_summary')->info('Résumé IA généré avec succès.', [
            'request_id' => $requestId,
            'patient_ref' => $patientRef,
            'provider' => $meta['provider'] ?? null,
            'model' => $meta['model'] ?? null,
            'latency_ms' => $meta['latency_ms'] ?? null,
        ]);

        return $summary;
    }

    private function markFailed(PatientSummary $summary, Throwable $e, string $requestId, ?string $patientRef): void
    {
        $errorCode = $this->errorCodeFor($e);

        $summary->fill([
            'status' => 'failed',
            'error_code' => $errorCode,
            'error_message' => $e->getMessage(),
            'completed_at' => now(),
        ])->save();

        // Design §14: error_code only, at 'error' level — never the
        // payload, never $e->getMessage() (even though our own
        // exceptions already carry a safe generic message, logging
        // only the normalized code keeps this channel's content
        // contract identical regardless of what a given exception
        // happens to say).
        Log::channel('patient_summary')->error('Échec de la génération du résumé IA.', [
            'request_id' => $requestId,
            'patient_ref' => $patientRef,
            'error_code' => $errorCode,
        ]);
    }

    private function errorCodeFor(Throwable $e): string
    {
        return match ($e::class) {
            \App\Exceptions\PatientSummary\SummaryServiceUnavailableException::class => 'SERVICE_UNAVAILABLE',
            \App\Exceptions\PatientSummary\InvalidSummaryResponseException::class => 'INVALID_RESPONSE',
            default => 'INTERNAL_ERROR',
        };
    }
}

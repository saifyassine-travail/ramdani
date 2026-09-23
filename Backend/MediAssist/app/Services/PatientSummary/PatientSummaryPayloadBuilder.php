<?php

namespace App\Services\PatientSummary;

/**
 * Orchestrates the full payload construction pipeline for one patient:
 * MedicalHistoryAggregator (raw data) → MedicalHistoryPreprocessor
 * (structured, chronological) → PatientAnonymizer (PII-free). Also
 * computes `input_hash`, the deterministic fingerprint of the
 * anonymized payload used by PatientSummaryService (étape 12) to
 * decide whether a cached summary can be reused instead of calling
 * Django again.
 *
 * This is the only entry point the rest of the application should use
 * to build a summary payload — callers must never invoke the
 * aggregator/preprocessor/anonymizer individually.
 */
class PatientSummaryPayloadBuilder
{
    public function __construct(
        private readonly MedicalHistoryAggregator $aggregator,
        private readonly MedicalHistoryPreprocessor $preprocessor,
        private readonly PatientAnonymizer $anonymizer,
    ) {}

    /**
     * @return array{payload: array, input_hash: string}
     *
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     * @throws \App\Exceptions\PatientSummary\IncompleteMedicalRecordException
     */
    public function build(int $patientId): array
    {
        $patient = $this->aggregator->load($patientId);
        $preprocessed = $this->preprocessor->process($patient);
        $payload = $this->anonymizer->anonymize($preprocessed);

        return [
            'payload' => $payload,
            'input_hash' => $this->computeInputHash($payload),
        ];
    }

    /**
     * sha256 of the payload canonicalized with recursively sorted
     * associative keys, so the hash only changes when the actual
     * *content* changes — never because of incidental PHP array
     * insertion order. List arrays (chronological consultations,
     * split allergies, etc.) are left in place: their order is
     * semantically meaningful and must not be normalized away.
     */
    public function computeInputHash(array $payload): string
    {
        return hash('sha256', $this->canonicalize($payload));
    }

    private function canonicalize(array $data): string
    {
        $this->sortRecursively($data);

        return json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    private function sortRecursively(array &$data): void
    {
        foreach ($data as &$value) {
            if (is_array($value)) {
                $this->sortRecursively($value);
            }
        }
        unset($value);

        if ($this->isAssociative($data)) {
            ksort($data);
        }
    }

    private function isAssociative(array $data): bool
    {
        return array_keys($data) !== range(0, count($data) - 1);
    }
}

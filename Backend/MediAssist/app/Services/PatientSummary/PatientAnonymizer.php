<?php

namespace App\Services\PatientSummary;

use App\Models\Patient;
use Illuminate\Support\Carbon;

/**
 * Final stage before the payload leaves Laravel: turns the structured
 * (but still fully identified) output of MedicalHistoryPreprocessor
 * into the anonymized JSON sent to the Django microservice — see
 * docs/patient-summary-ai-design.md §7 for the locked schema.
 *
 * SECURITY-CRITICAL. This is the only line of defense on the Laravel
 * side against leaking personal data to an external service (Django's
 * pii_guard, built in a later step, is defense-in-depth — it must
 * never be the only safeguard). Two deliberate design choices support
 * that:
 *
 *   1. Every output field is built explicitly from a whitelist. This
 *      class never spreads or forwards a raw model array wholesale,
 *      so a new column added to `patients` or `appointments` tomorrow
 *      cannot leak here by accident — it simply won't appear until
 *      someone deliberately adds a line for it.
 *   2. anonymize() ends with a recursive scan that throws if a
 *      forbidden key is ever found in the result, as a safety net
 *      against a future regression in this file itself.
 *
 * Pure transformation: no database access, no HTTP calls.
 */
class PatientAnonymizer
{
    /**
     * Keys that must never appear anywhere in the anonymized payload.
     * Checked recursively by assertNoForbiddenKeys() as a defensive
     * safety net — not the primary mechanism (the whitelist is).
     */
    private const FORBIDDEN_KEYS = [
        'first_name', 'last_name', 'CIN', 'guardian_cin', 'guardian_relation',
        'phone_num', 'email', 'mutuelle', 'file_path', 'ID_patient', 'ID_RV',
        'address', 'birth_day', 'DDR',
    ];

    /**
     * @param array $preprocessed Output of MedicalHistoryPreprocessor::process():
     *              ['patient' => Patient, 'age' => ?int, 'consultations' => array[]]
     */
    public function anonymize(array $preprocessed): array
    {
        $anonymized = [
            'patient' => $this->anonymizePatient($preprocessed['patient'], $preprocessed['age'] ?? null),
            'consultations' => array_map(
                fn (array $consultation) => $this->anonymizeConsultation($consultation),
                $preprocessed['consultations']
            ),
        ];

        $this->assertNoForbiddenKeys($anonymized);

        return $anonymized;
    }

    private function anonymizePatient(Patient $patient, ?int $age): array
    {
        return $this->withoutEmptyValues([
            'patient_ref' => $this->buildPatientRef((int) $patient->ID_patient),
            'age' => $age,
            'gender' => $patient->gender,
            'blood_type' => $patient->blood_type,
            'allergies' => $this->splitFreeTextList($patient->allergies),
            'chronic_conditions' => $this->splitFreeTextList($patient->chronic_conditions),
            'notes' => $this->stripPiiPatterns($patient->notes),
            'weeks_since_last_period' => $this->weeksSinceLastPeriod($patient->DDR),
        ]);
    }

    private function anonymizeConsultation(array $consultation): array
    {
        $vitals = $consultation['vitals'] ?? null;

        if (isset($consultation['bmi'])) {
            $vitals = ($vitals ?? []) + ['bmi' => $consultation['bmi']];
        }

        return $this->withoutEmptyValues([
            'date' => $consultation['date'] ?? null,
            'type' => $consultation['type'] ?? null,
            'diagnostic' => $this->stripPiiPatterns($consultation['diagnostic'] ?? null),
            'vitals' => $vitals,
            'clinical_notes' => $this->stripPiiPatterns($consultation['clinical_notes'] ?? null),
            'medical_acts' => $consultation['medical_acts'] ?? [],
            'prescriptions' => $consultation['prescriptions'] ?? [],
            'analyses_requested' => $consultation['analyses_requested'] ?? [],
            'reports' => $this->anonymizeReports($consultation['reports'] ?? []),
        ]);
    }

    private function anonymizeReports(array $reports): array
    {
        return array_map(fn (array $report) => [
            'type' => $report['type'],
            'description' => $this->stripPiiPatterns($report['description'] ?? null),
        ], $reports);
    }

    /**
     * HMAC-SHA256 of the patient ID, keyed by the application secret —
     * deterministic for a given install (same patient always yields the
     * same ref, so the cache mechanism in later steps works), but
     * cannot be reversed back to a patient ID without APP_KEY. Never
     * persisted or logged on the Django side.
     */
    private function buildPatientRef(int $patientId): string
    {
        $hash = hash_hmac('sha256', (string) $patientId, (string) config('app.key'));

        return substr($hash, 0, 16);
    }

    private function weeksSinceLastPeriod(mixed $ddr): ?int
    {
        if (empty($ddr)) {
            return null;
        }

        return (int) Carbon::parse($ddr)->diffInWeeks(now());
    }

    /**
     * `allergies` / `chronic_conditions` are free-text columns in the
     * database. Split on common separators so the schema's array
     * contract is honored without inventing structure that isn't
     * really there — each fragment is kept verbatim, never reworded.
     */
    private function splitFreeTextList(?string $text): array
    {
        if (trim((string) $text) === '') {
            return [];
        }

        return collect(preg_split('/[,;\n]+/u', $text))
            ->map(fn (string $part) => trim($part))
            ->filter(fn (string $part) => $part !== '')
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Best-effort defense-in-depth for free-text fields typed by a
     * human (patient notes, diagnostic, clinical notes, report
     * descriptions): redacts patterns that look like an email, a
     * Moroccan phone number, or a CIN-like token. This is NOT the
     * primary anonymization mechanism — the whitelist in
     * anonymizePatient()/anonymizeConsultation() is — it only catches
     * PII that was typed where it shouldn't have been.
     */
    private function stripPiiPatterns(?string $text): ?string
    {
        if (trim((string) $text) === '') {
            return null;
        }

        $patterns = [
            '/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i' => '[email supprimé]',
            '/(?:\+?212|0)[\s.\-]?[5-7](?:[\s.\-]?\d){8}/' => '[téléphone supprimé]',
            '/\b[A-Za-z]{1,2}\d{4,7}\b/' => '[identifiant supprimé]',
        ];

        $cleaned = preg_replace(array_keys($patterns), array_values($patterns), $text);
        $cleaned = trim($cleaned);

        return $cleaned !== '' ? $cleaned : null;
    }

    private function withoutEmptyValues(array $data): array
    {
        return array_filter(
            $data,
            fn ($value) => $value !== null && $value !== '' && $value !== []
        );
    }

    /**
     * Defense-in-depth: throws if a forbidden key is ever found
     * anywhere in the anonymized payload, however deeply nested. This
     * should never trigger given the whitelist-only construction above
     * — it exists to fail loudly instead of silently leaking if this
     * class is ever modified carelessly.
     */
    private function assertNoForbiddenKeys(array $data): void
    {
        array_walk_recursive($data, function ($value, $key) {
            if (in_array($key, self::FORBIDDEN_KEYS, true)) {
                throw new \RuntimeException(
                    "PatientAnonymizer produced a forbidden key in its output: '{$key}'. " .
                    'This must never happen — review the field whitelist in this class.'
                );
            }
        });
    }
}

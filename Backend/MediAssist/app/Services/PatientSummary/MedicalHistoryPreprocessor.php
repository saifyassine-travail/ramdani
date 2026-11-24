<?php

namespace App\Services\PatientSummary;

use App\Models\Appointment;
use App\Models\CaseDescription;
use App\Models\Patient;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * Transforms the raw, eager-loaded Patient graph produced by
 * MedicalHistoryAggregator into a clean intermediate structure: a
 * chronological list of consultations with resolved vitals, a computed
 * BMI, deduplicated prescriptions, requested analyses and reports.
 *
 * Pure transformation: no database access, no HTTP calls, no
 * anonymization (see PatientAnonymizer for that). Fully testable with
 * an already-hydrated Patient instance.
 *
 * Scope decisions for this version (see docs/IMPLEMENTATION_PROGRESS.md,
 * Étape 3):
 * - No cross-consultation merging of recurring prescriptions. Only
 *   exact duplicates within the SAME consultation are collapsed.
 * - `custom_measures_values` keys are passed through as-is, without
 *   resolving them against the clinic's settings catalog.
 */
class MedicalHistoryPreprocessor
{
    public function process(Patient $patient): array
    {
        $consultations = $patient->Appointment
            ->filter(fn (Appointment $appointment) => $appointment->status !== 'Annulé')
            ->sortBy('appointment_date')
            ->values()
            ->map(fn (Appointment $appointment) => $this->buildConsultation($appointment))
            ->all();

        return [
            'patient' => $patient,
            'age' => $this->calculateAge($patient->birth_day),
            'consultations' => $consultations,
        ];
    }

    private function buildConsultation(Appointment $appointment): array
    {
        $case = $appointment->caseDescription;

        return $this->pruneEmpty([
            'appointment' => $appointment,
            'date' => $this->normalizeDate($appointment->appointment_date),
            'type' => $appointment->type,
            'diagnostic' => $this->nullIfBlank($appointment->diagnostic),
            'vitals' => $this->buildVitals($case),
            'bmi' => $this->calculateBmi($case),
            'clinical_notes' => $this->buildClinicalNotes($case),
            'medical_acts' => $this->extractMedicalActNames($appointment->medical_acts),
            'prescriptions' => $this->buildPrescriptions($appointment->medicaments),
            'analyses_requested' => $this->buildAnalyses($appointment->analyses),
            'reports' => $this->buildReports($appointment->compteRendus),
        ]);
    }

    private function buildVitals(?CaseDescription $case): ?array
    {
        if (!$case) {
            return null;
        }

        $vitals = $this->pruneEmpty([
            'weight_kg' => $case->weight,
            'height_cm' => $case->tall,
            'blood_pressure' => $this->nullIfBlank($case->blood_pressure),
            'temperature_c' => $case->temperature,
            'spo2' => $case->spo2,
            'pulse' => $case->pulse,
            'custom' => $this->resolveCustomMeasures($case->custom_measures_values),
        ]);

        return $vitals !== [] ? $vitals : null;
    }

    private function calculateBmi(?CaseDescription $case): ?float
    {
        if (!$case || empty($case->weight) || empty($case->tall)) {
            return null;
        }

        $heightMeters = $case->tall / 100;

        if ($heightMeters <= 0) {
            return null;
        }

        return round($case->weight / ($heightMeters ** 2), 1);
    }

    private function buildClinicalNotes(?CaseDescription $case): ?string
    {
        if (!$case) {
            return null;
        }

        $parts = array_filter(
            [trim((string) $case->case_description), trim((string) $case->notes)],
            fn (string $part) => $part !== ''
        );

        return $parts !== [] ? implode(' — ', $parts) : null;
    }

    /**
     * `medical_acts` is stored as an array of {name, price} (see
     * SettingsController / Appointment.medical_acts). Only the name is
     * clinically relevant — price is billing/administrative data and is
     * dropped here, same as `mutuelle` in the anonymizer.
     */
    private function extractMedicalActNames(?array $medicalActs): array
    {
        if (!$medicalActs) {
            return [];
        }

        return collect($medicalActs)
            ->map(function ($act) {
                if (is_array($act)) {
                    return $act['name'] ?? null;
                }

                return is_string($act) ? $act : null;
            })
            ->filter(fn (?string $name) => filled($name))
            ->values()
            ->all();
    }

    /**
     * CaseDescription has no `array` cast on custom_measures_values, so
     * it may come back as a raw JSON string depending on how it was
     * written. Decoded defensively here rather than touching that model
     * (out of scope for this step).
     */
    private function resolveCustomMeasures(mixed $raw): array
    {
        if (is_string($raw)) {
            $decoded = json_decode($raw, true);

            return is_array($decoded) ? $decoded : [];
        }

        return is_array($raw) ? $raw : [];
    }

    /**
     * Deduplicates prescriptions within a single consultation only —
     * two pivot rows with the same name/dosage/frequency/duration
     * collapse to one entry. Recurring treatments across different
     * consultations are intentionally NOT merged in this version.
     */
    private function buildPrescriptions(Collection $medicaments): array
    {
        $seen = [];
        $prescriptions = [];

        foreach ($medicaments as $medicament) {
            $entry = [
                'name' => $medicament->name,
                'dosage' => $medicament->pivot->dosage ?? null,
                'frequency' => $medicament->pivot->frequence ?? null,
                'duration' => $medicament->pivot->duree ?? null,
            ];

            $key = implode('|', $entry);

            if (isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;
            $prescriptions[] = $entry;
        }

        return $prescriptions;
    }

    private function buildAnalyses(Collection $analyses): array
    {
        return $analyses
            ->map(fn ($analysis) => [
                'type' => $analysis->type_analyse,
                'department' => $analysis->departement,
            ])
            ->all();
    }

    private function buildReports(Collection $compteRendus): array
    {
        return $compteRendus
            ->map(fn ($compteRendu) => [
                'type' => $compteRendu->type,
                'description' => $compteRendu->description,
            ])
            ->all();
    }

    private function calculateAge(?string $birthDay): ?int
    {
        if (empty($birthDay)) {
            return null;
        }

        return Carbon::parse($birthDay)->age;
    }

    /**
     * appointment_date is not cast to Carbon on the Appointment model,
     * so it may arrive as a raw "Y-m-d" or "Y-m-d H:i:s" string
     * depending on the DB driver — normalized to a plain date string.
     */
    private function normalizeDate(mixed $date): ?string
    {
        if (empty($date)) {
            return null;
        }

        return substr((string) $date, 0, 10);
    }

    private function nullIfBlank(?string $value): ?string
    {
        $trimmed = trim((string) $value);

        return $trimmed !== '' ? $trimmed : null;
    }

    /**
     * Recursively strips null, empty-string and empty-array values so
     * the pipeline never carries noise downstream to the LLM prompt.
     */
    private function pruneEmpty(array $data): array
    {
        $pruned = [];

        foreach ($data as $key => $value) {
            if (is_array($value)) {
                $value = $this->pruneEmpty($value);

                if ($value === []) {
                    continue;
                }
            } elseif ($value === null || $value === '') {
                continue;
            }

            $pruned[$key] = $value;
        }

        return $pruned;
    }
}

<?php

namespace Tests\Unit\Services\PatientSummary;

use App\Models\Appointment;
use App\Models\CaseDescription;
use App\Models\Patient;
use App\Services\PatientSummary\MedicalHistoryAggregator;
use App\Services\PatientSummary\MedicalHistoryPreprocessor;
use App\Services\PatientSummary\PatientAnonymizer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PatientAnonymizerTest extends TestCase
{
    use RefreshDatabase;

    private PatientAnonymizer $anonymizer;

    protected function setUp(): void
    {
        parent::setUp();
        $this->anonymizer = new PatientAnonymizer();
    }

    /**
     * A patient with every PII field populated with an obviously
     * identifiable, greppable value — used to assert none of it
     * survives, anywhere in the serialized output.
     */
    private function makeFullyIdentifiedPatient(array $overrides = []): Patient
    {
        return Patient::create(array_merge([
            'first_name' => 'Fatima',
            'last_name' => 'Zahra-Alaoui',
            'birth_day' => now()->subYears(34)->format('Y-m-d'),
            'gender' => 'Female',
            'CIN' => 'AB123456',
            'guardian_cin' => null,
            'phone_num' => '0612345678',
            'email' => 'fatima.zahra@example.com',
            'mutuelle' => 'CNSS',
            'allergies' => 'Pénicilline, Aspirine',
            'chronic_conditions' => 'Diabète type 2; HTA',
            'notes' => 'Contact: fatima.zahra@example.com ou 0612345678, CIN AB123456',
            'blood_type' => 'O+',
            'DDR' => now()->subWeeks(6)->format('Y-m-d'),
        ], $overrides));
    }

    private function preprocessed(Patient $patient, array $consultations = []): array
    {
        return ['patient' => $patient, 'age' => 34, 'consultations' => $consultations];
    }

    public function test_patient_ref_is_deterministic_and_differs_between_patients(): void
    {
        $patientA = $this->makeFullyIdentifiedPatient(['CIN' => 'AA111111']);
        $patientB = $this->makeFullyIdentifiedPatient(['CIN' => 'BB222222']);

        $resultA1 = $this->anonymizer->anonymize($this->preprocessed($patientA));
        $resultA2 = $this->anonymizer->anonymize($this->preprocessed($patientA));
        $resultB = $this->anonymizer->anonymize($this->preprocessed($patientB));

        $this->assertSame($resultA1['patient']['patient_ref'], $resultA2['patient']['patient_ref']);
        $this->assertNotSame($resultA1['patient']['patient_ref'], $resultB['patient']['patient_ref']);
        $this->assertSame(16, strlen($resultA1['patient']['patient_ref']));
    }

    public function test_no_pii_field_or_value_survives_anywhere_in_the_serialized_output(): void
    {
        $patient = $this->makeFullyIdentifiedPatient();

        $result = $this->anonymizer->anonymize($this->preprocessed($patient, [[
            'date' => '2026-01-01',
            'type' => 'Consultation',
            'diagnostic' => 'Contactez le 0612345678 pour le suivi, CIN AB123456',
            'clinical_notes' => 'Patiente joignable à fatima.zahra@example.com',
            'reports' => [['type' => 'Labo', 'description' => 'RAS, cf CIN AB123456']],
        ]]));

        $json = json_encode($result, JSON_UNESCAPED_UNICODE);

        foreach (['first_name', 'last_name', 'CIN', 'phone_num', 'email', 'mutuelle', 'ID_patient', 'guardian_cin'] as $forbiddenKey) {
            $this->assertArrayNotHasKeyRecursive($forbiddenKey, $result);
        }

        foreach (['Fatima', 'Zahra-Alaoui', 'AB123456', '0612345678', 'fatima.zahra@example.com', 'CNSS'] as $piiValue) {
            $this->assertStringNotContainsString($piiValue, $json, "Leaked PII value found: {$piiValue}");
        }
    }

    public function test_allergies_and_chronic_conditions_are_split_into_arrays(): void
    {
        $patient = $this->makeFullyIdentifiedPatient([
            'allergies' => 'Pénicilline, Aspirine; Latex',
            'chronic_conditions' => "Diabète type 2\nHTA",
        ]);

        $result = $this->anonymizer->anonymize($this->preprocessed($patient));

        $this->assertSame(['Pénicilline', 'Aspirine', 'Latex'], $result['patient']['allergies']);
        $this->assertSame(['Diabète type 2', 'HTA'], $result['patient']['chronic_conditions']);
    }

    public function test_ddr_is_converted_to_weeks_and_raw_date_never_appears(): void
    {
        $patient = $this->makeFullyIdentifiedPatient(['DDR' => now()->subWeeks(6)->format('Y-m-d')]);

        $result = $this->anonymizer->anonymize($this->preprocessed($patient));

        $this->assertSame(6, $result['patient']['weeks_since_last_period']);
        $this->assertArrayNotHasKey('DDR', $result['patient']);
        $json = json_encode($result);
        $this->assertStringNotContainsString($patient->DDR, $json);
    }

    public function test_ddr_is_omitted_when_not_set(): void
    {
        $patient = $this->makeFullyIdentifiedPatient(['DDR' => null]);

        $result = $this->anonymizer->anonymize($this->preprocessed($patient));

        $this->assertArrayNotHasKey('weeks_since_last_period', $result['patient']);
    }

    public function test_notes_email_and_phone_and_cin_patterns_are_redacted(): void
    {
        $patient = $this->makeFullyIdentifiedPatient([
            'notes' => 'Joignable au 0612345678 ou fatima.zahra@example.com, CIN AB123456',
        ]);

        $result = $this->anonymizer->anonymize($this->preprocessed($patient));

        $this->assertStringNotContainsString('0612345678', $result['patient']['notes']);
        $this->assertStringNotContainsString('fatima.zahra@example.com', $result['patient']['notes']);
        $this->assertStringNotContainsString('AB123456', $result['patient']['notes']);
        $this->assertStringContainsString('[téléphone supprimé]', $result['patient']['notes']);
        $this->assertStringContainsString('[email supprimé]', $result['patient']['notes']);
        $this->assertStringContainsString('[identifiant supprimé]', $result['patient']['notes']);
    }

    public function test_diagnostic_clinical_notes_and_report_description_are_also_filtered(): void
    {
        $patient = $this->makeFullyIdentifiedPatient(['notes' => null]);

        $result = $this->anonymizer->anonymize($this->preprocessed($patient, [[
            'date' => '2026-01-01',
            'type' => 'Consultation',
            'diagnostic' => 'Rappeler au 0612345678',
            'clinical_notes' => 'Email de contact: fatima.zahra@example.com',
            'reports' => [['type' => 'Labo', 'description' => 'Voir dossier CIN AB123456']],
        ]]));

        $consultation = $result['consultations'][0];
        $this->assertStringNotContainsString('0612345678', $consultation['diagnostic']);
        $this->assertStringNotContainsString('fatima.zahra@example.com', $consultation['clinical_notes']);
        $this->assertStringNotContainsString('AB123456', $consultation['reports'][0]['description']);
    }

    public function test_bmi_is_merged_into_vitals(): void
    {
        $patient = $this->makeFullyIdentifiedPatient(['notes' => null]);

        $result = $this->anonymizer->anonymize($this->preprocessed($patient, [[
            'date' => '2026-01-01',
            'type' => 'Consultation',
            'vitals' => ['weight_kg' => 70.0, 'height_cm' => 175.0],
            'bmi' => 22.9,
        ]]));

        $this->assertSame(22.9, $result['consultations'][0]['vitals']['bmi']);
        $this->assertSame(70.0, $result['consultations'][0]['vitals']['weight_kg']);
    }

    public function test_empty_optional_patient_fields_are_omitted(): void
    {
        $patient = $this->makeFullyIdentifiedPatient([
            'allergies' => null,
            'chronic_conditions' => null,
            'notes' => null,
            'blood_type' => null,
            'DDR' => null,
        ]);

        $result = $this->anonymizer->anonymize($this->preprocessed($patient));

        foreach (['allergies', 'chronic_conditions', 'notes', 'blood_type', 'weeks_since_last_period'] as $key) {
            $this->assertArrayNotHasKey($key, $result['patient']);
        }
        $this->assertArrayHasKey('patient_ref', $result['patient']);
        $this->assertArrayHasKey('gender', $result['patient']);
    }

    public function test_full_pipeline_end_to_end_produces_a_clean_anonymized_payload(): void
    {
        $patient = $this->makeFullyIdentifiedPatient();
        $appointment = Appointment::create([
            'ID_patient' => $patient->ID_patient,
            'appointment_date' => '2026-01-01',
            'type' => 'Consultation',
            'status' => 'Terminé',
            'diagnostic' => 'Angine, rappeler au 0612345678',
        ]);
        CaseDescription::create([
            'case_description' => 'Douleur pharyngée',
            'weight' => 70,
            'tall' => 175,
            'ID_RV' => $appointment->ID_RV,
        ]);

        $loaded = (new MedicalHistoryAggregator())->load($patient->ID_patient);
        $preprocessed = (new MedicalHistoryPreprocessor())->process($loaded);
        $result = $this->anonymizer->anonymize($preprocessed);

        $this->assertArrayHasKey('patient', $result);
        $this->assertArrayHasKey('consultations', $result);
        $this->assertArrayHasKey('patient_ref', $result['patient']);
        $this->assertSame(22.9, $result['consultations'][0]['vitals']['bmi']);

        $json = json_encode($result, JSON_UNESCAPED_UNICODE);
        foreach (['Fatima', 'Zahra-Alaoui', 'AB123456', '0612345678', 'fatima.zahra@example.com'] as $piiValue) {
            $this->assertStringNotContainsString($piiValue, $json);
        }
    }

    private function assertArrayNotHasKeyRecursive(string $forbiddenKey, array $data): void
    {
        $found = false;
        array_walk_recursive($data, function ($value, $key) use ($forbiddenKey, &$found) {
            if ($key === $forbiddenKey) {
                $found = true;
            }
        });
        $this->assertFalse($found, "Forbidden key '{$forbiddenKey}' found in anonymized output.");
    }
}

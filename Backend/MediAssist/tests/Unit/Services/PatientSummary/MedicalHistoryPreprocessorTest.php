<?php

namespace Tests\Unit\Services\PatientSummary;

use App\Models\Analysis;
use App\Models\Appointment;
use App\Models\CaseDescription;
use App\Models\CompteRendu;
use App\Models\Medicament;
use App\Models\Patient;
use App\Services\PatientSummary\MedicalHistoryAggregator;
use App\Services\PatientSummary\MedicalHistoryPreprocessor;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class MedicalHistoryPreprocessorTest extends TestCase
{
    use RefreshDatabase;

    private MedicalHistoryPreprocessor $preprocessor;

    protected function setUp(): void
    {
        parent::setUp();
        $this->preprocessor = new MedicalHistoryPreprocessor();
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
        ], $overrides));
    }

    /** Loads through the real aggregator so the preprocessor is tested
     *  against exactly the shape it receives in production. */
    private function load(int $patientId): Patient
    {
        return (new MedicalHistoryAggregator())->load($patientId);
    }

    public function test_it_computes_age_from_birth_day(): void
    {
        $patient = $this->makePatient(['birth_day' => now()->subYears(34)->format('Y-m-d')]);
        $this->makeAppointment($patient);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $this->assertSame(34, $result['age']);
    }

    public function test_it_orders_consultations_chronologically_ascending(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient, ['appointment_date' => '2026-03-01']);
        $this->makeAppointment($patient, ['appointment_date' => '2026-01-01']);
        $this->makeAppointment($patient, ['appointment_date' => '2026-02-01']);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $dates = array_column($result['consultations'], 'date');
        $this->assertSame(['2026-01-01', '2026-02-01', '2026-03-01'], $dates);
    }

    public function test_it_computes_bmi_from_weight_and_height(): void
    {
        $patient = $this->makePatient();
        $appointment = $this->makeAppointment($patient);
        CaseDescription::create([
            'case_description' => 'RAS',
            'weight' => 70,
            'tall' => 175,
            'ID_RV' => $appointment->ID_RV,
        ]);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $this->assertSame(22.9, $result['consultations'][0]['bmi']);
        $this->assertSame(70.0, $result['consultations'][0]['vitals']['weight_kg']);
        $this->assertSame(175.0, $result['consultations'][0]['vitals']['height_cm']);
    }

    public function test_vitals_is_null_when_no_measurements_are_present(): void
    {
        $patient = $this->makePatient();
        $appointment = $this->makeAppointment($patient);
        // case_description is required, but no actual vital was recorded.
        CaseDescription::create([
            'case_description' => 'Consultation de routine',
            'ID_RV' => $appointment->ID_RV,
        ]);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $this->assertArrayNotHasKey('vitals', $result['consultations'][0]);
        $this->assertArrayNotHasKey('bmi', $result['consultations'][0]);
        $this->assertSame('Consultation de routine', $result['consultations'][0]['clinical_notes']);
    }

    public function test_empty_optional_fields_are_pruned_not_left_as_null_or_empty_array(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient, ['diagnostic' => null]);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));
        $consultation = $result['consultations'][0];

        $this->assertArrayNotHasKey('diagnostic', $consultation);
        $this->assertArrayNotHasKey('vitals', $consultation);
        $this->assertArrayNotHasKey('medical_acts', $consultation);
        $this->assertArrayNotHasKey('prescriptions', $consultation);
        $this->assertArrayNotHasKey('analyses_requested', $consultation);
        $this->assertArrayNotHasKey('reports', $consultation);
    }

    public function test_it_extracts_medical_act_names_and_drops_price(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient, [
            'medical_acts' => [
                ['name' => 'Échographie pelvienne', 'price' => 400],
                ['name' => 'Consultation', 'price' => 250],
            ],
        ]);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $this->assertSame(
            ['Échographie pelvienne', 'Consultation'],
            $result['consultations'][0]['medical_acts']
        );
    }

    public function test_it_deduplicates_identical_prescriptions_within_the_same_consultation(): void
    {
        $patient = $this->makePatient();
        $appointment = $this->makeAppointment($patient);
        $medicament = Medicament::create(['name' => 'Doliprane', 'price' => 12.5]);

        // Simulate the same treatment attached twice to the same appointment
        // (e.g. a duplicated pivot row) — should collapse to a single entry.
        $appointment->medicaments()->attach($medicament->ID_Medicament, [
            'dosage' => '500mg', 'frequence' => '3x/jour', 'duree' => '5 jours',
        ]);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $this->assertCount(1, $result['consultations'][0]['prescriptions']);
        $this->assertSame([
            'name' => 'Doliprane',
            'dosage' => '500mg',
            'frequency' => '3x/jour',
            'duration' => '5 jours',
        ], $result['consultations'][0]['prescriptions'][0]);
    }

    public function test_it_does_not_merge_the_same_prescription_across_different_consultations(): void
    {
        $patient = $this->makePatient();
        $medicament = Medicament::create(['name' => 'Doliprane', 'price' => 12.5]);

        $first = $this->makeAppointment($patient, ['appointment_date' => '2026-01-01']);
        $first->medicaments()->attach($medicament->ID_Medicament, [
            'dosage' => '500mg', 'frequence' => '3x/jour', 'duree' => '5 jours',
        ]);

        $second = $this->makeAppointment($patient, ['appointment_date' => '2026-02-01']);
        $second->medicaments()->attach($medicament->ID_Medicament, [
            'dosage' => '500mg', 'frequence' => '3x/jour', 'duree' => '5 jours',
        ]);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $this->assertCount(1, $result['consultations'][0]['prescriptions']);
        $this->assertCount(1, $result['consultations'][1]['prescriptions']);
    }

    public function test_it_maps_analyses_and_reports(): void
    {
        $patient = $this->makePatient();
        $appointment = $this->makeAppointment($patient);

        $analysis = Analysis::create(['type_analyse' => 'NFS', 'departement' => 'Analyse']);
        $appointment->analyses()->attach($analysis->ID_Analyse);

        $compteRendu = new CompteRendu(['type' => 'Radiologie', 'description' => 'RAS']);
        $compteRendu->ID_RV = $appointment->ID_RV;
        $compteRendu->save();

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $this->assertSame(
            [['type' => 'NFS', 'department' => 'Analyse']],
            $result['consultations'][0]['analyses_requested']
        );
        $this->assertSame(
            [['type' => 'Radiologie', 'description' => 'RAS']],
            $result['consultations'][0]['reports']
        );
    }

    public function test_custom_measures_values_are_passed_through_raw_without_resolution(): void
    {
        $patient = $this->makePatient();
        $appointment = $this->makeAppointment($patient);
        CaseDescription::create([
            'case_description' => 'RAS',
            'custom_measures_values' => json_encode(['glyc' => '1.2']),
            'ID_RV' => $appointment->ID_RV,
        ]);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $this->assertSame(['glyc' => '1.2'], $result['consultations'][0]['vitals']['custom']);
    }

    public function test_it_excludes_cancelled_consultations(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient, ['status' => 'Terminé', 'appointment_date' => '2026-01-01']);
        $this->makeAppointment($patient, ['status' => 'Annulé', 'appointment_date' => '2026-01-02']);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $this->assertCount(1, $result['consultations']);
    }

    public function test_the_output_carries_the_raw_appointment_reference_for_the_anonymizer(): void
    {
        $patient = $this->makePatient();
        $appointment = $this->makeAppointment($patient);

        $result = $this->preprocessor->process($this->load($patient->ID_patient));

        $this->assertTrue($result['consultations'][0]['appointment']->is($appointment));
        $this->assertTrue($result['patient']->is($patient));
    }
}

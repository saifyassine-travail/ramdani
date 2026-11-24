<?php

namespace Tests\Unit\Services\PatientSummary;

use App\Exceptions\PatientSummary\IncompleteMedicalRecordException;
use App\Models\Appointment;
use App\Models\Patient;
use App\Services\PatientSummary\MedicalHistoryAggregator;
use App\Services\PatientSummary\MedicalHistoryPreprocessor;
use App\Services\PatientSummary\PatientAnonymizer;
use App\Services\PatientSummary\PatientSummaryPayloadBuilder;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PatientSummaryPayloadBuilderTest extends TestCase
{
    use RefreshDatabase;

    private PatientSummaryPayloadBuilder $builder;

    protected function setUp(): void
    {
        parent::setUp();
        $this->builder = new PatientSummaryPayloadBuilder(
            new MedicalHistoryAggregator(),
            new MedicalHistoryPreprocessor(),
            new PatientAnonymizer()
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

    public function test_it_returns_a_payload_and_a_sha256_input_hash(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        $result = $this->builder->build($patient->ID_patient);

        $this->assertArrayHasKey('payload', $result);
        $this->assertArrayHasKey('input_hash', $result);
        $this->assertArrayHasKey('patient', $result['payload']);
        $this->assertArrayHasKey('consultations', $result['payload']);
        $this->assertArrayHasKey('patient_ref', $result['payload']['patient']);
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', $result['input_hash']);
    }

    public function test_input_hash_is_stable_across_repeated_calls_on_unchanged_data(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        $first = $this->builder->build($patient->ID_patient);
        $second = $this->builder->build($patient->ID_patient);

        $this->assertSame($first['input_hash'], $second['input_hash']);
    }

    public function test_input_hash_changes_when_a_new_consultation_is_added(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient, ['appointment_date' => '2026-01-01']);

        $before = $this->builder->build($patient->ID_patient);

        $this->makeAppointment($patient, ['appointment_date' => '2026-02-01', 'diagnostic' => 'Nouvelle consultation']);

        $after = $this->builder->build($patient->ID_patient);

        $this->assertNotSame($before['input_hash'], $after['input_hash']);
    }

    public function test_input_hash_is_independent_of_associative_key_insertion_order(): void
    {
        $a = ['patient' => ['gender' => 'Male', 'age' => 30], 'consultations' => []];
        $b = ['consultations' => [], 'patient' => ['age' => 30, 'gender' => 'Male']];

        $this->assertSame(
            $this->builder->computeInputHash($a),
            $this->builder->computeInputHash($b)
        );
    }

    public function test_input_hash_still_differs_when_list_order_changes(): void
    {
        $a = ['consultations' => [['date' => '2026-01-01'], ['date' => '2026-02-01']]];
        $b = ['consultations' => [['date' => '2026-02-01'], ['date' => '2026-01-01']]];

        $this->assertNotSame(
            $this->builder->computeInputHash($a),
            $this->builder->computeInputHash($b)
        );
    }

    public function test_it_propagates_model_not_found_for_a_nonexistent_patient(): void
    {
        $this->expectException(ModelNotFoundException::class);

        $this->builder->build(999999);
    }

    public function test_it_propagates_incomplete_medical_record_exception(): void
    {
        $patient = $this->makePatient();

        $this->expectException(IncompleteMedicalRecordException::class);

        $this->builder->build($patient->ID_patient);
    }
}

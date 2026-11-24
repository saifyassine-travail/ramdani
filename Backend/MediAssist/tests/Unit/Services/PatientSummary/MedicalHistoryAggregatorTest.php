<?php

namespace Tests\Unit\Services\PatientSummary;

use App\Exceptions\PatientSummary\IncompleteMedicalRecordException;
use App\Models\Analysis;
use App\Models\Appointment;
use App\Models\CaseDescription;
use App\Models\Certificate;
use App\Models\CompteRendu;
use App\Models\Medicament;
use App\Models\Patient;
use App\Models\PatientDocument;
use App\Services\PatientSummary\MedicalHistoryAggregator;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class MedicalHistoryAggregatorTest extends TestCase
{
    use RefreshDatabase;

    private MedicalHistoryAggregator $aggregator;

    protected function setUp(): void
    {
        parent::setUp();
        $this->aggregator = new MedicalHistoryAggregator();
    }

    private function makePatient(): Patient
    {
        return Patient::create([
            'first_name' => 'Test',
            'last_name' => 'Patient',
            'birth_day' => '1990-01-01',
            'gender' => 'Male',
            'CIN' => 'AB' . random_int(100000, 999999),
            'phone_num' => '0600000000',
        ]);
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

    /**
     * Attaches one of every nested relation (vitals, report, analysis,
     * prescription) to the given appointment, so tests can assert that
     * the whole graph is eager-loaded, not just the appointments.
     */
    private function attachFullMedicalData(Appointment $appointment): void
    {
        CaseDescription::create([
            'case_description' => 'Motif de consultation test',
            'weight' => 70,
            'tall' => 175,
            'ID_RV' => $appointment->ID_RV,
        ]);

        $compteRendu = new CompteRendu(['type' => 'Radiologie', 'description' => 'RAS']);
        $compteRendu->ID_RV = $appointment->ID_RV;
        $compteRendu->save();

        $analysis = Analysis::create(['type_analyse' => 'NFS', 'departement' => 'Analyse']);
        $appointment->analyses()->attach($analysis->ID_Analyse);

        $medicament = Medicament::create(['name' => 'Doliprane', 'price' => 12.5]);
        $appointment->medicaments()->attach($medicament->ID_Medicament, [
            'dosage' => '500mg',
            'frequence' => '3x/jour',
            'duree' => '5 jours',
        ]);
    }

    public function test_it_loads_a_patient_with_the_full_relation_graph(): void
    {
        $patient = $this->makePatient();
        $appointment = $this->makeAppointment($patient);
        $this->attachFullMedicalData($appointment);

        Certificate::create([
            'start_date' => '2026-01-01',
            'end_date' => '2026-01-03',
            'ID_patient' => $patient->ID_patient,
        ]);

        PatientDocument::create([
            'ID_patient' => $patient->ID_patient,
            'document_name' => 'scan.pdf',
            'document_type' => 'scan',
            'file_path' => '/storage/scan.pdf',
        ]);

        $loaded = $this->aggregator->load($patient->ID_patient);

        $this->assertTrue($loaded->relationLoaded('Appointment'));
        $this->assertTrue($loaded->relationLoaded('certificats'));
        $this->assertTrue($loaded->relationLoaded('documents'));

        $loadedAppointment = $loaded->Appointment->first();
        $this->assertTrue($loadedAppointment->relationLoaded('caseDescription'));
        $this->assertTrue($loadedAppointment->relationLoaded('compteRendus'));
        $this->assertTrue($loadedAppointment->relationLoaded('analyses'));
        $this->assertTrue($loadedAppointment->relationLoaded('medicaments'));

        $this->assertNotNull($loadedAppointment->caseDescription);
        $this->assertCount(1, $loadedAppointment->compteRendus);
        $this->assertCount(1, $loadedAppointment->analyses);
        $this->assertCount(1, $loadedAppointment->medicaments);
        $this->assertCount(1, $loaded->certificats);
        $this->assertCount(1, $loaded->documents);
    }

    public function test_it_excludes_cancelled_appointments(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient, ['status' => 'Terminé', 'appointment_date' => '2026-01-01']);
        $this->makeAppointment($patient, ['status' => 'Annulé', 'appointment_date' => '2026-01-02']);

        $loaded = $this->aggregator->load($patient->ID_patient);

        $this->assertCount(1, $loaded->Appointment);
        $this->assertSame('Terminé', $loaded->Appointment->first()->status);
    }

    public function test_it_orders_appointments_chronologically_ascending(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient, ['appointment_date' => '2026-03-01']);
        $this->makeAppointment($patient, ['appointment_date' => '2026-01-01']);
        $this->makeAppointment($patient, ['appointment_date' => '2026-02-01']);

        $loaded = $this->aggregator->load($patient->ID_patient);

        // appointment_date is not cast to Carbon on the Appointment model
        // (only medical_acts is), so it comes back as a raw string here.
        $dates = $loaded->Appointment->pluck('appointment_date')
            ->map(fn ($date) => substr((string) $date, 0, 10))
            ->values()
            ->all();

        $this->assertSame(['2026-01-01', '2026-02-01', '2026-03-01'], $dates);
    }

    public function test_it_throws_model_not_found_for_a_nonexistent_patient(): void
    {
        $this->expectException(ModelNotFoundException::class);

        $this->aggregator->load(999999);
    }

    public function test_it_throws_incomplete_medical_record_when_patient_has_no_appointments(): void
    {
        $patient = $this->makePatient();

        $this->expectException(IncompleteMedicalRecordException::class);

        $this->aggregator->load($patient->ID_patient);
    }

    public function test_it_throws_incomplete_medical_record_when_all_appointments_are_cancelled(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient, ['status' => 'Annulé']);

        $this->expectException(IncompleteMedicalRecordException::class);

        $this->aggregator->load($patient->ID_patient);
    }

    public function test_query_count_does_not_grow_with_the_number_of_appointments(): void
    {
        $patientWithOneAppointment = $this->makePatient();
        $appointment = $this->makeAppointment($patientWithOneAppointment);
        $this->attachFullMedicalData($appointment);

        DB::enableQueryLog();
        $loaded = $this->aggregator->load($patientWithOneAppointment->ID_patient);
        // Force lazy access so any hidden N+1 query would actually fire.
        foreach ($loaded->Appointment as $appt) {
            $appt->caseDescription;
            $appt->compteRendus->count();
            $appt->analyses->count();
            $appt->medicaments->count();
        }
        $loaded->certificats->count();
        $loaded->documents->count();
        $queryCountForOneAppointment = count(DB::getQueryLog());
        DB::flushQueryLog();
        DB::disableQueryLog();

        $patientWithThreeAppointments = $this->makePatient();
        foreach (range(1, 3) as $i) {
            $appt = $this->makeAppointment($patientWithThreeAppointments, [
                'appointment_date' => "2026-0{$i}-01",
            ]);
            $this->attachFullMedicalData($appt);
        }

        DB::enableQueryLog();
        $loadedMany = $this->aggregator->load($patientWithThreeAppointments->ID_patient);
        foreach ($loadedMany->Appointment as $appt) {
            $appt->caseDescription;
            $appt->compteRendus->count();
            $appt->analyses->count();
            $appt->medicaments->count();
        }
        $loadedMany->certificats->count();
        $loadedMany->documents->count();
        $queryCountForThreeAppointments = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertSame(
            $queryCountForOneAppointment,
            $queryCountForThreeAppointments,
            'Query count must stay constant regardless of the number of appointments (no N+1).'
        );
    }
}

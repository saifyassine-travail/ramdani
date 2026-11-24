<?php

namespace Tests\Unit\Models;

use App\Models\Patient;
use App\Models\PatientSummary;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PatientSummaryTest extends TestCase
{
    use RefreshDatabase;

    private function makePatient(): Patient
    {
        return Patient::create([
            'first_name' => 'Test',
            'last_name' => 'Patient',
            'birth_day' => '1990-01-01',
            'gender' => 'Male',
            'CIN' => 'AB123456',
            'phone_num' => '0600000000',
        ]);
    }

    private function makeUser(): User
    {
        // 'role' is not mass-assignable (OWASP A04) — assign explicitly
        // after create(), same pattern as SettingsController.
        $user = User::create([
            'name' => 'Dr Test',
            'email' => 'dr.test@example.com',
            'password' => bcrypt('secret'),
        ]);
        $user->role = 'admin';
        $user->save();

        return $user;
    }

    public function test_it_belongs_to_a_patient(): void
    {
        $patient = $this->makePatient();

        $summary = PatientSummary::create([
            'ID_patient' => $patient->ID_patient,
            'input_hash' => hash('sha256', 'payload'),
            'status' => 'pending',
        ]);

        $this->assertTrue($summary->patient->is($patient));
        $this->assertTrue($patient->summaries->first()->is($summary));
    }

    public function test_it_belongs_to_the_generating_user(): void
    {
        $patient = $this->makePatient();
        $user = $this->makeUser();

        $summary = PatientSummary::create([
            'ID_patient' => $patient->ID_patient,
            'input_hash' => hash('sha256', 'payload'),
            'status' => 'completed',
            'generated_by' => $user->id,
        ]);

        $this->assertTrue($summary->generatedBy->is($user));
    }

    public function test_generated_by_is_nullable(): void
    {
        $patient = $this->makePatient();

        $summary = PatientSummary::create([
            'ID_patient' => $patient->ID_patient,
            'input_hash' => hash('sha256', 'payload'),
            'status' => 'pending',
        ]);

        $this->assertNull($summary->generated_by);
        $this->assertNull($summary->generatedBy);
    }

    public function test_summary_json_is_cast_to_array(): void
    {
        $patient = $this->makePatient();

        $summary = PatientSummary::create([
            'ID_patient' => $patient->ID_patient,
            'input_hash' => hash('sha256', 'payload'),
            'status' => 'completed',
            'summary_json' => ['overview' => 'RAS', 'key_points' => ['a', 'b']],
        ]);

        $summary->refresh();

        $this->assertIsArray($summary->summary_json);
        $this->assertSame(['overview' => 'RAS', 'key_points' => ['a', 'b']], $summary->summary_json);
    }

    public function test_default_status_is_pending(): void
    {
        $patient = $this->makePatient();

        $summary = PatientSummary::create([
            'ID_patient' => $patient->ID_patient,
            'input_hash' => hash('sha256', 'payload'),
        ]);

        $summary->refresh();

        $this->assertSame('pending', $summary->status);
    }

    public function test_deleting_patient_cascades_to_summaries(): void
    {
        $patient = $this->makePatient();

        PatientSummary::create([
            'ID_patient' => $patient->ID_patient,
            'input_hash' => hash('sha256', 'payload'),
            'status' => 'pending',
        ]);

        $patient->delete();

        $this->assertDatabaseCount('patient_summaries', 0);
    }

    public function test_deleting_user_sets_generated_by_to_null(): void
    {
        $patient = $this->makePatient();
        $user = $this->makeUser();

        $summary = PatientSummary::create([
            'ID_patient' => $patient->ID_patient,
            'input_hash' => hash('sha256', 'payload'),
            'status' => 'completed',
            'generated_by' => $user->id,
        ]);

        $user->forceDelete();
        $summary->refresh();

        $this->assertNull($summary->generated_by);
    }
}

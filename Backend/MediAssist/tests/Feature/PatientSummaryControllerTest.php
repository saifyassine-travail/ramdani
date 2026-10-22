<?php

namespace Tests\Feature;

use App\Models\Appointment;
use App\Models\Patient;
use App\Models\PatientSummary;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PatientSummaryControllerTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // The DjangoSummaryClient circuit breaker is cache-backed and
        // must never leak between tests.
        Cache::flush();

        Config::set('services.django_ai', [
            'base_uri' => 'https://django-ai.test',
            'api_key' => 'test-shared-secret',
            'timeout' => 25,
            'connect_timeout' => 5,
        ]);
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

    private function makeUser(array $overrides = []): User
    {
        $attributes = array_merge([
            'name' => 'Dr Test',
            'email' => 'dr' . random_int(100000, 999999) . '@test.local',
            'password' => bcrypt('secret'),
            'role' => 'nurse',
            // The {id}/summary routes sit behind permission:patients
            // (see routes/api.php) — without this, EnsurePermission
            // rejects every request with a 403 before it even reaches
            // the controller.
            'permissions' => json_encode(['patients']),
        ], $overrides);

        // 'role'/'permissions' are not mass-assignable (OWASP A04) — assign
        // explicitly after create(), same pattern as SettingsController.
        $role = $attributes['role'];
        $permissions = $attributes['permissions'];
        unset($attributes['role'], $attributes['permissions']);

        $user = User::create($attributes);
        $user->role = $role;
        $user->permissions = $permissions;
        $user->save();

        return $user;
    }

    private function successBody(): array
    {
        return [
            'request_id' => 'placeholder',
            'status' => 'success',
            'summary' => ['overview' => 'RAS', 'key_points' => []],
            'meta' => ['provider' => 'ollama', 'model' => 'llama3', 'tokens_prompt' => 10, 'tokens_completion' => 5, 'latency_ms' => 100],
            'disclaimer' => 'Résumé généré par IA...',
        ];
    }

    public function test_generate_returns_200_with_the_structured_summary(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);
        $user = $this->makeUser();

        $response = $this->actingAs($user)->postJson("/api/patients/{$patient->ID_patient}/summary");

        $response->assertStatus(200)
            ->assertJsonPath('status', 'completed')
            ->assertJsonPath('summary.overview', 'RAS')
            ->assertJsonPath('meta.provider', 'ollama')
            ->assertJsonPath('disclaimer', fn ($value) => is_string($value) && $value !== '');
    }

    public function test_generate_a_second_time_hits_the_cache_and_sends_no_http_request(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);
        $user = $this->makeUser();

        $this->actingAs($user)->postJson("/api/patients/{$patient->ID_patient}/summary")->assertStatus(200);
        Http::assertSentCount(1);

        $second = $this->actingAs($user)->postJson("/api/patients/{$patient->ID_patient}/summary");

        $second->assertStatus(200);
        Http::assertSentCount(1);
        $this->assertSame(1, PatientSummary::count());
    }

    public function test_generate_returns_422_for_a_nonexistent_patient(): void
    {
        // Route {id} is validated by GeneratePatientSummaryRequest's
        // `exists:patients,ID_patient` rule (design §9) — a failing
        // FormRequest rule is a standard Laravel validation error
        // (422), not a 404.
        $user = $this->makeUser();

        $response = $this->actingAs($user)->postJson('/api/patients/999999/summary');

        $response->assertStatus(422);
        $this->assertArrayHasKey('errors', $response->json());
    }

    public function test_generate_returns_422_when_the_patient_has_no_exploitable_history(): void
    {
        $patient = $this->makePatient();
        $user = $this->makeUser();

        $response = $this->actingAs($user)->postJson("/api/patients/{$patient->ID_patient}/summary");

        $response->assertStatus(422);
        $this->assertStringNotContainsString('Exception', $response->json('message'));
    }

    public function test_generate_returns_503_and_a_generic_message_when_django_is_down(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response(status: 500)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);
        $user = $this->makeUser();

        $response = $this->actingAs($user)->postJson("/api/patients/{$patient->ID_patient}/summary");

        $response->assertStatus(503);
        $this->assertStringNotContainsString('Guzzle', $response->json('message'));
        $this->assertStringNotContainsString('cURL', $response->json('message'));
    }

    public function test_generate_is_rejected_when_unauthenticated(): void
    {
        $patient = $this->makePatient();
        $this->makeAppointment($patient);

        $response = $this->postJson("/api/patients/{$patient->ID_patient}/summary");

        $response->assertStatus(401);
    }

    public function test_a_sixth_call_within_a_minute_is_rate_limited(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);
        $user = $this->makeUser();

        foreach (range(1, 5) as $_) {
            $this->actingAs($user)
                ->postJson("/api/patients/{$patient->ID_patient}/summary", ['force' => true])
                ->assertStatus(200);
        }

        $sixth = $this->actingAs($user)->postJson("/api/patients/{$patient->ID_patient}/summary", ['force' => true]);

        $sixth->assertStatus(429);
    }

    public function test_show_returns_the_last_persisted_summary_without_calling_django(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);
        $user = $this->makeUser();

        $this->actingAs($user)->postJson("/api/patients/{$patient->ID_patient}/summary")->assertStatus(200);
        Http::assertSentCount(1);

        $response = $this->actingAs($user)->getJson("/api/patients/{$patient->ID_patient}/summary");

        $response->assertStatus(200)->assertJsonPath('status', 'completed');
        Http::assertSentCount(1); // GET never calls Django
    }

    public function test_show_returns_404_when_no_summary_exists_yet(): void
    {
        $patient = $this->makePatient();
        $user = $this->makeUser();

        $response = $this->actingAs($user)->getJson("/api/patients/{$patient->ID_patient}/summary");

        $response->assertStatus(404);
    }

    public function test_destroy_deletes_the_summary_history(): void
    {
        Http::fake(['*/api/v1/summarize/' => Http::response($this->successBody(), 200)]);

        $patient = $this->makePatient();
        $this->makeAppointment($patient);
        $user = $this->makeUser();

        $this->actingAs($user)->postJson("/api/patients/{$patient->ID_patient}/summary")->assertStatus(200);
        $this->assertSame(1, PatientSummary::count());

        $response = $this->actingAs($user)->deleteJson("/api/patients/{$patient->ID_patient}/summary");

        $response->assertStatus(200);
        $this->assertSame(0, PatientSummary::count());
    }
}

<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Validates POST /patients/{id}/summary. Strict whitelist (design §9):
 * the route {id} must reference an existing patient, `force` is a
 * plain boolean, `language` is restricted to the two values the
 * pipeline actually supports — never a free-text value forwarded to
 * Django/the LLM.
 */
class GeneratePatientSummaryRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Authentication is enforced by the `auth:sanctum` route
        // middleware; every authenticated user may request a summary
        // for any patient (no per-patient ownership model exists
        // anywhere else in this project).
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->merge(['id' => $this->route('id')]);
    }

    public function rules(): array
    {
        return [
            'id' => ['required', 'integer', 'exists:patients,ID_patient'],
            'force' => ['sometimes', 'boolean'],
            'language' => ['sometimes', 'string', 'in:fr,en'],
        ];
    }

    public function patientId(): int
    {
        return (int) $this->validated('id');
    }

    public function forceRegeneration(): bool
    {
        return $this->boolean('force', false);
    }

    /**
     * @return array{language?: string}
     */
    public function summaryOptions(): array
    {
        return array_filter([
            'language' => $this->validated('language'),
        ], fn ($value) => $value !== null);
    }
}

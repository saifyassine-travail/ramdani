<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Shapes a `PatientSummary` row for React (design §2 step 13). The
 * disclaimer is a fixed constant rather than a stored column: it must
 * be shown "en permanence" (design §2 step 14) even for a summary
 * served from cache, and `patient_summaries` never persisted Django's
 * per-response disclaimer text (see migration, étape 1).
 */
class PatientSummaryResource extends JsonResource
{
    public const DISCLAIMER = 'Résumé généré par intelligence artificielle à titre d\'aide à la décision. '
        . 'À valider systématiquement par un professionnel de santé avant toute décision clinique.';

    // No top-level "data" envelope, for consistency with every other
    // controller in this project (all return flat JSON objects).
    public static $wrap = null;

    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'patient_id' => $this->ID_patient,
            'status' => $this->status,
            'summary' => $this->when($this->status === 'completed', $this->summary_json),
            'meta' => $this->when($this->status === 'completed', [
                'provider' => $this->provider,
                'model' => $this->model_name,
                'tokens_prompt' => $this->tokens_prompt,
                'tokens_completion' => $this->tokens_completion,
                'latency_ms' => $this->latency_ms,
            ]),
            'error' => $this->when($this->status === 'failed', [
                'code' => $this->error_code,
                'message' => $this->error_message,
            ]),
            'disclaimer' => self::DISCLAIMER,
            'requested_at' => $this->requested_at?->toIso8601String(),
            'completed_at' => $this->completed_at?->toIso8601String(),
        ];
    }
}

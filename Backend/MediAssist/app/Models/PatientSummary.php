<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PatientSummary extends Model
{
    use HasFactory;

    protected $table = 'patient_summaries';

    protected $fillable = [
        'ID_patient',
        'input_hash',
        'status',
        'summary_json',
        'provider',
        'model_name',
        'tokens_prompt',
        'tokens_completion',
        'latency_ms',
        'error_code',
        'error_message',
        'generated_by',
        'requested_at',
        'completed_at',
    ];

    protected $casts = [
        'summary_json' => 'array',
        'requested_at' => 'datetime',
        'completed_at' => 'datetime',
    ];

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'ID_patient', 'ID_patient');
    }

    public function generatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'generated_by');
    }
}

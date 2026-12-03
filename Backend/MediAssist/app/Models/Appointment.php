<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Appointment extends Model
{
    use HasFactory;

    protected $table = 'appointments';
    protected $fillable = ['appointment_date',        'status',
        'queue_number',
        'mutuelle',
        'is_free_consultation',
        'pre_free_consultation_payment',
        'payement',
        'credit',
        'diagnostic',
        'type',
        'consultation_started_at',
        'consultation_ended_at',
        'updated_at',
        'ID_patient',
        'medical_acts',
        'notes'];

    protected $casts = [
        'medical_acts' => 'array',
        // OWASP C2 : contenu clinique, jamais recherché en SQL — chiffré
        // au repos (voir docs/SECURITE-C2-CRYPTOGRAPHIE.md).
        'diagnostic' => 'encrypted',
        'notes' => 'encrypted',
    ];

    protected $primaryKey = 'ID_RV';



    public function patient(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(Patient::class, 'ID_patient', 'ID_patient');
    }

    public function analyses()
    {
        return $this->belongsToMany(Analysis::class, 'appointment_analyse', 'ID_RV', 'ID_Analyse')
            ->withPivot('analyse_no', 'created_at')
            ->orderBy('pivot_analyse_no', 'asc')
            ->orderBy('pivot_created_at', 'asc')
            ->withTimestamps();
    }


    public function medicaments()
    {
        return $this->belongsToMany(Medicament::class, 'appointment_medicament', 'ID_RV', 'ID_Medicament')
            ->withPivot('dosage', 'frequence', 'duree', 'unite', 'ordonnance_no', 'created_at')
            ->orderBy('pivot_ordonnance_no', 'asc')
            ->orderBy('pivot_created_at', 'asc')
            ->withTimestamps();
    }

    public function compteRendus()
    {
        return $this->hasMany(CompteRendu::class, 'ID_RV');
    }

    public function caseDescription()
    {
        return $this->hasOne(CaseDescription::class, 'ID_RV', 'ID_RV');
    }

    /**
     * Visits where something was actually written down: a prescription line, an
     * analysis request, a filled-in case description, or a diagnostic.
     *
     * The case description is checked FIELD BY FIELD, not with a plain
     * whereHas(): a row is created as soon as the doctor opens the consultation
     * screen, so 3 261 of the 3 460 rows in this database are entirely blank.
     * Treating "a case description exists" as "the patient was seen" marks
     * almost every booked slot as a real visit, which is the bug this scope
     * exists to avoid.
     *
     * `diagnostic` is an encrypted column, so it is compared as stored
     * ciphertext — non-empty ciphertext means a value was written. Checked
     * against the live data: no row stores an encrypted empty string, so this
     * produces no false positives.
     */
    public function scopeRecordedSomething(\Illuminate\Database\Eloquent\Builder $query): \Illuminate\Database\Eloquent\Builder
    {
        return $query->where(function ($q) {
            $q->whereHas('medicaments')
                ->orWhereHas('analyses')
                ->orWhereHas('caseDescription', function ($c) {
                    $c->where(function ($f) {
                        $f->whereRaw("coalesce(trim(case_description), '') <> ''")
                            ->orWhereRaw("coalesce(trim(notes), '') <> ''")
                            ->orWhereRaw("coalesce(trim(blood_pressure), '') <> ''")
                            ->orWhereNotNull('weight')
                            ->orWhereNotNull('pulse')
                            ->orWhereNotNull('temperature')
                            ->orWhereNotNull('tall')
                            ->orWhereNotNull('spo2')
                            // json column: Postgres has no `json = text`
                            // operator, hence the cast rather than a where().
                            ->orWhereRaw("coalesce(custom_measures_values::text, '') not in ('', '{}', '[]', 'null')");
                    });
                })
                ->orWhere(function ($d) {
                    $d->whereNotNull('diagnostic')->where('diagnostic', '<>', '');
                });
        });
    }

    /**
     * Booked slots the patient never turned up for: in the past, nothing
     * recorded, no money involved, and the consultation never started.
     *
     * Deliberately NOT based on `status`. Status is unreliable here — 831 of
     * the 1 078 past appointments still marked "Programmé" were paid for, so
     * the patient plainly came and nobody advanced the status. Money and
     * recorded content are the trustworthy signals.
     *
     * A free consultation is excluded even though it is paid 0: it is still a
     * visit. An appointment carrying an unpaid balance is excluded by the
     * credit check, so no outstanding debt can ever be hidden from a bill.
     */
    public function scopePatientDidNotCome(\Illuminate\Database\Eloquent\Builder $query): \Illuminate\Database\Eloquent\Builder
    {
        return $query
            ->whereDate('appointment_date', '<', now()->toDateString())
            ->whereNot(fn ($q) => $q->recordedSomething())
            ->where(fn ($q) => $q->whereNull('payement')->orWhere('payement', 0))
            ->where(fn ($q) => $q->whereNull('credit')->orWhere('credit', 0))
            // `total_fee` is deliberately NOT part of this: it holds 300 on all
            // 7 195 rows in this database — the standing tariff written at
            // booking time — so testing it would exclude every appointment and
            // the filter would never match anything. `payement` and `credit`
            // are the columns that record money actually taken or owed.
            ->where(fn ($q) => $q->whereNull('is_free_consultation')->orWhere('is_free_consultation', false))
            ->whereNull('consultation_started_at');
    }

    
}

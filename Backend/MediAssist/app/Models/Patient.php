<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use App\Models\Appointment;

class Patient extends Model
{
    use HasFactory;

    protected $table = 'patients';
    protected $primaryKey = 'ID_patient';

    protected $fillable = [
        'first_name',
        'last_name',
        'birth_day',
        'gender',
        'CIN',
        'guardian_cin',
        'guardian_relation',
        'phone_num',
        'email',
        'mutuelle',
        'allergies',
        'chronic_conditions',
        'notes',
        'archived',
        'DDR',
        'blood_type',
        'photo_base64',
    ];

    protected $casts = [
        // OWASP C2 : scan de pièce d'identité, jamais recherché en SQL —
        // chiffré au repos. CIN/guardian_cin/phone_num/notes restent en
        // clair volontairement : ils sont recherchés en ILIKE
        // (PatientController::search) et le chiffrement Laravel produit un
        // texte différent à chaque sauvegarde, rendant ILIKE inutilisable
        // (voir docs/SECURITE-C2-CRYPTOGRAPHIE.md pour le compromis retenu).
        'photo_base64' => 'encrypted',
        // Retiré de la recherche ILIKE (PatientController::search) pour
        // pouvoir être chiffré : c'était le seul filtre SQL sur ce champ.
        // CIN/guardian_cin/phone_num restent volontairement en clair — la
        // recherche par sous-chaîne dessus est conservée (décision produit).
        'notes' => 'encrypted',
    ];

    public function Appointment(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(Appointment::class, 'ID_patient');
    }

    public function certificats(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(Certificate::class, 'ID_patient');
    }
    /**
     * The patient's most recent actual visit.
     *
     * A slot they never turned up for is not a visit, so it must not become the
     * answer to "Dernière Visite". It also has to agree with the visit list in
     * the patient file (PatientController::show), which hides those rows — a
     * date shown above a table that does not contain it reads as a bug.
     */
    public function lastAppointment()
{
    return $this->hasOne(Appointment::class, 'ID_patient', 'ID_patient')
        ->where('appointment_date', '<=', now())
        ->whereNot(fn ($q) => $q->patientDidNotCome())
        ->latest('appointment_date');
}

public function nextAppointment()
{
    return $this->hasOne(Appointment::class, 'ID_patient', 'ID_patient')
        ->where('appointment_date', '>', now())
        ->oldest('appointment_date');
}

public function documents()
{
    return $this->hasMany(PatientDocument::class, 'ID_patient', 'ID_patient');
}

public function summaries()
{
    return $this->hasMany(PatientSummary::class, 'ID_patient', 'ID_patient');
}
}

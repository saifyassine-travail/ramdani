<?php

namespace App\Services\PatientSummary;

use App\Exceptions\PatientSummary\IncompleteMedicalRecordException;
use App\Models\Patient;

/**
 * Loads the complete raw medical record of a patient in a single
 * eager-loaded query graph (appointments, vitals, reports, analyses,
 * prescriptions, certificates, document metadata).
 *
 * This class performs no data transformation and no anonymization —
 * see MedicalHistoryPreprocessor and PatientAnonymizer for that.
 *
 * IMPORTANT: this class does NOT check whether the calling user is
 * authorized to access this patient's data. That check must happen
 * upstream (controller / policy) before load() is called.
 */
class MedicalHistoryAggregator
{
    /**
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException if no
     *         patient exists with this ID.
     * @throws IncompleteMedicalRecordException if the patient exists but
     *         has no non-cancelled appointment to summarize.
     */
    public function load(int $patientId): Patient
    {
        $patient = Patient::with([
            'Appointment' => fn ($query) => $query
                ->where('status', '!=', 'Annulé')
                ->orderBy('appointment_date'),
            'Appointment.caseDescription',
            'Appointment.compteRendus',
            'Appointment.analyses',
            'Appointment.medicaments',
            'certificats',
            'documents',
        ])->findOrFail($patientId);

        if ($patient->Appointment->isEmpty()) {
            throw IncompleteMedicalRecordException::forPatient($patientId);
        }

        return $patient;
    }
}

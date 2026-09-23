<?php

namespace App\Exceptions\PatientSummary;

use RuntimeException;

/**
 * Thrown when a patient exists but has no usable appointment history
 * (no appointments at all, or every appointment is cancelled) — there
 * is nothing clinically meaningful to build a summary from.
 */
class IncompleteMedicalRecordException extends RuntimeException
{
    public static function forPatient(int $patientId): self
    {
        return new self(
            "Le patient #{$patientId} n'a aucun historique médical exploitable (aucun rendez-vous valide)."
        );
    }
}

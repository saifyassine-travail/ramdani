<?php

namespace App\Http\Controllers;

use App\Exceptions\PatientSummary\IncompleteMedicalRecordException;
use App\Exceptions\PatientSummary\InvalidSummaryResponseException;
use App\Exceptions\PatientSummary\SummaryServiceUnavailableException;
use App\Http\Requests\GeneratePatientSummaryRequest;
use App\Http\Resources\PatientSummaryResource;
use App\Models\Patient;
use App\Models\PatientSummary;
use App\Services\PatientSummary\PatientSummaryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Exposes the "Résumé Intelligent du Dossier Patient" feature to
 * React (design §9). Never talks to PatientSummaryPayloadBuilder or
 * DjangoSummaryClient directly — PatientSummaryService (étape 12) is
 * the single entry point.
 */
class PatientSummaryController extends Controller
{
    public function __construct(private readonly PatientSummaryService $service) {}

    /**
     * POST /patients/{id}/summary — generates a new summary, or
     * returns a cached one if the dossier is unchanged and `force`
     * was not passed.
     */
    public function generate(GeneratePatientSummaryRequest $request): JsonResponse
    {
        try {
            $summary = $this->service->generate(
                $request->patientId(),
                $request->summaryOptions(),
                $request->forceRegeneration(),
                $request->user(),
            );
        } catch (IncompleteMedicalRecordException) {
            return $this->errorResponse(
                422,
                'Le dossier de ce patient ne contient pas encore assez d\'informations pour générer un résumé.'
            );
        } catch (SummaryServiceUnavailableException|InvalidSummaryResponseException) {
            return $this->errorResponse(
                503,
                'Le service de résumé IA est temporairement indisponible. Merci de réessayer plus tard.'
            );
        }

        return (new PatientSummaryResource($summary))
            ->response()
            ->setStatusCode(200);
    }

    /**
     * GET /patients/{id}/summary — returns the last persisted summary
     * (any status) without ever calling Django.
     */
    public function show(int $id): JsonResponse
    {
        Patient::findOrFail($id);

        $summary = PatientSummary::query()
            ->where('ID_patient', $id)
            ->latest('requested_at')
            ->first();

        if (!$summary) {
            return $this->errorResponse(404, 'Aucun résumé IA n\'a encore été généré pour ce patient.');
        }

        return (new PatientSummaryResource($summary))->response();
    }

    /**
     * DELETE /patients/{id}/summary — erases the summary history of
     * the patient (RGPD / droit à l'oubli, design §9).
     */
    public function destroy(int $id): JsonResponse
    {
        Patient::findOrFail($id);

        $deleted = PatientSummary::query()->where('ID_patient', $id)->delete();

        return response()->json([
            'message' => 'Historique des résumés IA supprimé.',
            'deleted_count' => $deleted,
        ]);
    }

    /**
     * Generic, user-safe error envelope — never the exception message
     * of an upstream failure, never a stack trace (design §12).
     */
    private function errorResponse(int $status, string $message): JsonResponse
    {
        return response()->json(['message' => $message], $status);
    }
}

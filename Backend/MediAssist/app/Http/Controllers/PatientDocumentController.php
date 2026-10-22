<?php

namespace App\Http\Controllers;

use App\Models\PatientDocument;
use App\Models\Patient;
use App\Support\UploadedFileGuard;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

class PatientDocumentController extends Controller
{
    public function index($patientId)
    {
        try {
            $documents = PatientDocument::where('ID_patient', $patientId)
                ->orderBy('uploaded_at', 'desc')
                ->get();

            return response()->json([
                'success' => true,
                'data' => $documents,
            ]);
        } catch (\Exception $e) {
            Log::error('Error fetching patient documents: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Failed to fetch documents',
            ], 500);
        }
    }

    public function store(Request $request, $patientId)
    {
        try {
            // OWASP: n'existait pas — n'importe quel type de fichier était
            // accepté. 'mimes:' seul reste basé sur l'extension déclarée ;
            // UploadedFileGuard::assertRealMimeIn() vérifie le contenu réel
            // (magic bytes) juste après.
            $request->validate([
                'file' => 'required|file|mimes:pdf,jpg,jpeg,png,webp|max:10240', // 10MB max
                'document_type' => 'nullable|string',
            ]);

            $file = $request->file('file');
            UploadedFileGuard::assertRealMimeIn($file, [
                'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
            ]);
            $originalName = $file->getClientOriginalName();

            // Store file in storage/app/patient_documents/{patientId}/
            $path = $file->store("patient_documents/{$patientId}", 'local');

            $document = PatientDocument::create([
                'ID_patient' => $patientId,
                'document_name' => $originalName,
                'document_type' => $request->input('document_type', 'general'),
                'file_path' => $path,
                'file_size' => $file->getSize(),
            ]);

            return response()->json([
                'success' => true,
                'data' => $document,
                'message' => 'Document uploaded successfully',
            ]);
        } catch (ValidationException $e) {
            // Pas de $e->getMessage() ici : le round C3 a posé comme
            // invariant qu'aucun contrôleur ne renvoie de message
            // d'exception au client. Le détail utile est déjà dans errors[].
            return response()->json([
                'success' => false,
                'message' => 'Fichier invalide.',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Exception $e) {
            Log::error('Error uploading document: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Failed to upload document',
            ], 500);
        }
    }

    public function download($patientId, $documentId)
    {
        try {
            $document = PatientDocument::where('ID_patient', $patientId)->findOrFail($documentId);

            if (!Storage::exists($document->file_path)) {
                return response()->json([
                    'success' => false,
                    'message' => 'File not found',
                ], 404);
            }

            return Storage::download($document->file_path, $document->document_name);
        } catch (\Exception $e) {
            Log::error('Error downloading document: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Failed to download document',
            ], 500);
        }
    }

    public function destroy($patientId, $documentId)
    {
        try {
            $document = PatientDocument::where('ID_patient', $patientId)->findOrFail($documentId);

            // Delete file from storage
            if (Storage::exists($document->file_path)) {
                Storage::delete($document->file_path);
            }

            $document->delete();

            return response()->json([
                'success' => true,
                'message' => 'Document deleted successfully',
            ]);
        } catch (\Exception $e) {
            Log::error('Error deleting document: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Failed to delete document',
            ], 500);
        }
    }
}

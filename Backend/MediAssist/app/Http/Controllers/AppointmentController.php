<?php

namespace App\Http\Controllers;


use App\Http\Controllers\Controller;
use App\Models\Analysis;
use App\Models\Appointment;
use App\Models\AppNotification;
use App\Models\CaseDescription;
use App\Models\Medicament;
use App\Models\Patient;
use App\Services\ActivityLogger;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;

class AppointmentController extends Controller
{
    /**
     * GET /api/appointments/{date?}
     * List appointments of a given date (or today if none).
     */
    public function index($date = null)
    {
        try {
            // parse or fallback to today
            try {
                $parsedDate = $date ? Carbon::parse($date)->format('Y-m-d') : Carbon::now()->format('Y-m-d');
            } catch (\Exception $e) {
                Log::warning("Invalid date passed to index: {$date}. Using today.");
                $parsedDate = Carbon::now()->format('Y-m-d');
            }

            // `medicaments` alimente le traitement affiché sur la carte
            // « En consultation » : le médecin voit ce qu'il a déjà prescrit
            // sans avoir à ouvrir le dossier.
            $appointments = Appointment::with(['patient', 'caseDescription', 'medicaments'])
                ->whereDate('appointment_date', $parsedDate)
                ->orderBy('created_at', 'desc')
                ->get();

            $grouped = $appointments->groupBy('status')->map(function ($group) {
                return $group->values();
            });

            return response()->json([
                'success' => true,
                'date' => $parsedDate,
                'appointments' => $appointments,
                'grouped' => $grouped,
                'count' => $appointments->count(),
            ]);
        } catch (\Exception $e) {
            Log::error("AppointmentController@index error for date {$date}: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur lors du chargement des rendez-vous',
            ], 500);
        }
    }

    /**
     * POST /api/appointments/reorder
     * Body: { ids: [ID_RV, ...] }  — the waiting-room queue in its new order.
     * Renumbers those tickets 1..N (they must all belong to the same day), so
     * dragging a card to a new position really changes who is called next.
     */
    public function reorder(Request $request)
    {
        try {
            $validated = $request->validate([
                'ids'   => 'required|array|min:1',
                'ids.*' => 'integer|exists:appointments,ID_RV',
            ]);

            DB::transaction(function () use ($validated) {
                foreach (array_values($validated['ids']) as $i => $id) {
                    Appointment::where('ID_RV', $id)->update(['queue_number' => $i + 1]);
                }
            });

            return response()->json(['success' => true]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json(['success' => false, 'message' => 'Validation failed', 'errors' => $e->errors()], 422);
        } catch (\Exception $e) {
            Log::error('AppointmentController@reorder error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Impossible de réordonner la file'], 500);
        }
    }

    /**
     * GET /api/appointments/monthly-counts/{yearMonth}
     * Example: yearMonth = "2025-09"
     */
    public function monthlyCounts($yearMonth)
    {
        try {
            if (!preg_match('/^\d{4}-\d{2}$/', $yearMonth)) {
                return response()->json([
                    'success' => false,
                    'message' => 'Invalid format. Use YYYY-MM.',
                ], 400);
            }
            [$year, $month] = explode('-', $yearMonth);

            $driver = config('database.default');
            $dateExpr = $driver === 'pgsql'
                ? "appointment_date::date::text"
                : "DATE(appointment_date)";

            $appointments = Appointment::whereYear('appointment_date', $year)
                ->whereMonth('appointment_date', $month)
                ->selectRaw("{$dateExpr} as date, COUNT(*) as count")
                ->groupBy('appointment_date')
                ->pluck('count', 'date');

            return response()->json([
                'success' => true,
                'data' => $appointments,
            ]);
        } catch (\Exception $e) {
            Log::error("monthlyCounts error: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur serveur',
            ], 500);
        }
    }

    /**
     * POST /api/appointments/update-status
     * Body: { appointment_id, status }
     */
    public function updateStatus(Request $request)
    {
        try {
            $validated = $request->validate([
                'appointment_id' => 'required|integer|exists:appointments,ID_RV',
                'status' => 'required|string|in:scheduled,waiting,preparing,consulting,completed,canceled',
            ]);

            // if switching to consulting, ensure only one ongoing consultation allowed
            if ($request->status === 'consulting') {
                $currentConsultingCount = Appointment::where('status', 'En consultation')
                    ->whereDate('appointment_date', Carbon::today())
                    ->where('ID_RV', '!=', $request->appointment_id)
                    ->count();

                if ($currentConsultingCount >= 1) {
                    return response()->json([
                        'success' => false,
                        'message' => 'Un patient est déjà en consultation. Terminez-le d’abord.',
                        'error_type' => 'consultation_limit',
                    ], 422);
                }
            }

            $statusMapping = [
                'scheduled' => 'Programmé',
                'waiting' => 'Salle dattente',
                'preparing' => 'En préparation',
                'consulting' => 'En consultation',
                'completed' => 'Terminé',
                'canceled' => 'Annulé',
            ];

            $appointment = Appointment::where('ID_RV', $validated['appointment_id'])->firstOrFail();
            
            // Set timestamps based on status transition
            if ($validated['status'] === 'consulting' && !$appointment->consultation_started_at) {
                $appointment->consultation_started_at = now();
            }
            if ($validated['status'] === 'completed' && !$appointment->consultation_ended_at) {
                $appointment->consultation_ended_at = now();
            }

            // Waiting-room ticket: handed out when the patient leaves "Programmé"
            // and enters the flow, then kept until the visit is over. Cleared if
            // they go back to scheduled or get cancelled, so the number is only
            // ever held by someone actually in the queue.
            $inFlow = in_array($validated['status'], ['waiting', 'preparing', 'consulting', 'completed'], true);
            if ($inFlow) {
                if ($appointment->queue_number === null) {
                    $appointment->queue_number = (int) Appointment::whereDate('appointment_date', $appointment->appointment_date)
                        ->max('queue_number') + 1;
                }
            } else {
                $appointment->queue_number = null;
            }

            $appointment->status = $statusMapping[$validated['status']];
            $appointment->save();

            // Clear statistics cache if status changed to/from 'Terminé'
            \Illuminate\Support\Facades\Cache::forget('dashboard_stats_v1');

            // optionally return styling classes or whatever the frontend needs
            $statusColors = [
                'Programmé' => 'bg-blue-100 border-blue-400 text-blue-700',
                'Salle dattente' => 'bg-yellow-100 border-yellow-400 text-yellow-700',
                'En préparation' => 'bg-orange-100 border-orange-400 text-orange-700',
                'En consultation' => 'bg-purple-100 border-purple-400 text-purple-700',
                'Terminé' => 'bg-green-100 border-green-400 text-green-700',
                'Annulé' => 'bg-red-100 border-red-400 text-red-700',
            ];

            $colorClasses = explode(' ', $statusColors[$appointment->status] ?? '');

            return response()->json([
                'success' => true,
                'status' => $appointment->status,
                'queue_number' => $appointment->queue_number,
                'colors' => [
                    'bg' => $colorClasses[0] ?? null,
                    'border' => $colorClasses[1] ?? null,
                    'text' => $colorClasses[2] ?? null,
                ],
            ]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Exception $e) {
            Log::error("updateStatus exception: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur lors de la mise à jour du statut',
            ], 500);
        }
    }

    /**
     * POST /api/appointments/toggle-mutuelle
     * Body: { appointment_id }
     */
    public function toggleMutuelle(Request $request)
    {
        try {
            $validated = $request->validate([
                'appointment_id' => 'required|integer|exists:appointments,ID_RV',
                // Optional, and the reason this is no longer only a toggle: a
                // blind flip is not idempotent, so when the board showed a
                // stale value and the user clicked again to correct it, the
                // second request flipped the row straight back. A caller that
                // knows which value it wants now sends it; callers that omit
                // it keep the original flip behaviour.
                'mutuelle' => 'sometimes|boolean',
            ]);

            $appointment = Appointment::findOrFail($validated['appointment_id']);
            $previousMutuelle = (bool) $appointment->mutuelle;
            $appointment->mutuelle = array_key_exists('mutuelle', $validated)
                ? (bool) $validated['mutuelle']
                : ! $appointment->mutuelle;
            $appointment->save();
            $this->logFinancialChange($appointment, 'mutuelle', $previousMutuelle, (bool) $appointment->mutuelle);

            return response()->json([
                'success' => true,
                'mutuelle' => $appointment->mutuelle,
            ]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Exception $e) {
            Log::error("toggleMutuelle error: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur lors du basculement de mutuelle',
            ], 500);
        }
    }

    /**
     * POST /api/appointments/toggle-free-consultation
     * Body: { appointment_id }
     */
    /**
     * Audit entry for a change to money on an appointment.
     *
     * These endpoints are open to reception (role nurse) because reception is
     * who records payment here; this trail is what replaces the restriction
     * that used to stand in for accountability. It records the old and the new
     * value, so a payment quietly zeroed out is visible afterwards rather than
     * merely prevented. A no-op write (the same value sent again, which the
     * save dialog now does deliberately) is not logged — it would bury the
     * real changes.
     */
    private function logFinancialChange(Appointment $appointment, string $field, $old, $new): void
    {
        if ((string) $old === (string) $new) {
            return;
        }

        $format = static fn ($v) => is_bool($v) || $v === null
            ? var_export($v, true)
            : (string) $v;

        ActivityLogger::log(
            'appointment.' . $field . '_changed',
            sprintf(
                'RV #%d — %s : %s -> %s',
                $appointment->ID_RV,
                $field,
                $format($old),
                $format($new),
            ),
            $appointment,
        );
    }

    public function toggleFreeConsultation(Request $request)
    {
        try {
            $validated = $request->validate([
                'appointment_id' => 'required|integer|exists:appointments,ID_RV',
            ]);

            $appointment = Appointment::findOrFail($validated['appointment_id']);
            $previousFree = (bool) $appointment->is_free_consultation;
            $appointment->is_free_consultation = ! $appointment->is_free_consultation;

            if ($appointment->is_free_consultation) {
                // Turning ON: back up the real amount, then zero it. Backed up
                // server-side (not recomputed from acts) so this is correct
                // no matter how the price was originally set.
                $appointment->pre_free_consultation_payment = $appointment->payement;
                $appointment->payement = 0;
            } else {
                // Turning OFF: restore the exact amount that was backed up.
                if ($appointment->pre_free_consultation_payment !== null) {
                    $appointment->payement = $appointment->pre_free_consultation_payment;
                }
                $appointment->pre_free_consultation_payment = null;
            }

            $appointment->save();
            // Waiving a fee moves money, so it is audited like the others, and
            // the resulting amount is named explicitly: "free" alone would not
            // show that a 300 DH consultation became 0.
            $this->logFinancialChange(
                $appointment,
                'consultation_gratuite',
                $previousFree ? 'oui' : 'non',
                ($appointment->is_free_consultation ? 'oui' : 'non') . ' (payement ' . $appointment->payement . ')',
            );

            return response()->json([
                'success' => true,
                'is_free_consultation' => $appointment->is_free_consultation,
                'payement' => $appointment->payement,
            ]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Exception $e) {
            Log::error("toggleFreeConsultation error: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur lors du basculement de la consultation gratuite',
            ], 500);
        }
    }

    /**
     * PUT /api/appointments/{id}/details
     * Body: includes case_description, vital signs, medicaments, analyses, diagnostic, etc.
     */
    public function editAppointmentDetails(Request $request, $id)
    {
        try {
            DB::beginTransaction();

            // Row lock for the whole save. Every save deletes and re-inserts all
            // of this appointment's prescription lines; two saves overlapping
            // (a second device, or an autosave racing the Enregistrer button)
            // could interleave that delete/insert and leave lines duplicated,
            // missing, or rejected by the database. Serialised here, the second
            // save simply waits for the first to commit.
            $appointment = Appointment::whereKey($id)->lockForUpdate()->firstOrFail();

            $validated = $request->validate([
                'case_description' => 'nullable|string',
                'weight' => 'nullable|numeric|min:0|max:300',
                'pulse' => 'nullable|numeric|min:0|max:200',
                'temperature' => 'nullable|numeric|max:45',
                'blood_pressure' => 'nullable|string|max:20',
                'tall' => 'nullable|numeric|min:0|max:250',
                'spo2' => 'nullable|numeric|min:0|max:100',
                'DDR' => 'nullable|date',
                'notes' => 'nullable|string|max:255',
                'custom_measures_values' => 'nullable|array',
                'diagnostic' => 'nullable|string',
                'medicaments' => 'nullable|array',
                // Either an existing catalog id OR a free-text name the doctor typed
                // (a drug not yet in the catalog) is accepted for each row.
                'medicaments.*.ID_Medicament' => 'nullable|integer|exists:medicaments,ID_Medicament',
                'medicaments.*.custom_name' => 'nullable|string|max:255',
                // The columns are varchar(255). A max of 50 rejected a detailed
                // posology — "Matin:1/2,Midi:1/2,Soir:1/2;30min avant repas" runs
                // close — and the 422 failed the WHOLE save (every line, the case
                // notes, the diagnostic) without a single line in the error log.
                'medicaments.*.dosage' => 'nullable|string|max:255',
                'medicaments.*.frequence' => 'nullable|string|max:255',
                'medicaments.*.duree' => 'nullable|string|max:255',
                'medicaments.*.unite' => 'nullable|string|max:20',
                // Which ordonnance (1, 2, 3…) this medicament belongs to. One RDV
                // can have several independent ordonnances.
                'medicaments.*.ordonnance_no' => 'nullable|integer|min:1',
                'analyses' => 'nullable|array',
                'analyses.*.ID_Analyse' => 'required_with:analyses|exists:analyses,ID_Analyse',
                // Which analysis request (1, 2, 3…) this analyse belongs to.
                'analyses.*.analyse_no' => 'nullable|integer|min:1',
            ]);

            // Update diagnostic
            $appointment->diagnostic = $request->input('diagnostic');
            $appointment->save();

            // Update Patient DDR if present
            if ($request->has('DDR')) {
                $appointment->patient->update(['DDR' => $request->input('DDR')]);
            }

            // Update or create case description
           $caseData = [
    'case_description' => $request->input('case_description'),
    'weight' => $request->input('weight'),
    'pulse' => $request->input('pulse'),
    'temperature' => $request->input('temperature'),
    'blood_pressure' => $request->input('blood_pressure'),
    'tall' => $request->input('tall'),
    'spo2' => $request->input('spo2'),
    'notes' => $request->input('notes'),
    'custom_measures_values' => $request->has('custom_measures_values') ? json_encode($request->input('custom_measures_values')) : null,
];

// Remove all null or empty fields
$caseData = array_filter($caseData, fn($value) => $value !== null && $value !== '');

if (!empty($caseData)) {
    if ($appointment->caseDescription) {
        $appointment->caseDescription->update($caseData);
    } else {
        $appointment->caseDescription()->create($caseData);
    }
}


            // Save medicaments grouped by ordonnance. The same medicament may appear
            // in several ordonnances of one RDV, so a plain sync() (one row per drug)
            // is not enough — rebuild the pivot rows manually, keyed by
            // (medicament, ordonnance) to avoid duplicates within one ordonnance.
            $now = now();
            $medRows = [];
            $medOrder = 0;
            if ($request->has('medicaments')) {
                foreach ($request->input('medicaments') as $med) {
                    $medId = $med['ID_Medicament'] ?? null;

                    // Doctor typed a drug that isn't in the catalog: reuse an existing
                    // row with the same name (case-insensitive) or create a new one, so
                    // the prescription persists and prints like any other medicament.
                    if (empty($medId) && !empty($med['custom_name'])) {
                        $name = trim($med['custom_name']);
                        if ($name !== '') {
                            $medId = Medicament::whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
                                ->value('ID_Medicament')
                                ?? Medicament::create(['name' => $name])->ID_Medicament;
                        }
                    }

                    if (!empty($medId)) {
                        $ordNo = max(1, (int) ($med['ordonnance_no'] ?? 1));
                        // Incremental timestamp preserves the doctor's ordering inside
                        // each ordonnance (all rows are inserted in one save).
                        $ts = $now->copy()->addMilliseconds($medOrder++);
                        // A plain list, one row per line on screen. Rows used to be
                        // keyed by "{medicine}_{ordonnance}", so the same medicine
                        // entered twice in one ordonnance overwrote the earlier line
                        // and one line vanished on every save.
                        $unite = isset($med['unite']) ? trim((string) $med['unite']) : '';
                        $medRows[] = [
                            'ID_RV' => $appointment->ID_RV,
                            'ID_Medicament' => $medId,
                            'ordonnance_no' => $ordNo,
                            'dosage' => $med['dosage'] ?? null,
                            'frequence' => $med['frequence'] ?? null,
                            'duree' => $med['duree'] ?? null,
                            'unite' => $unite !== '' ? $unite : null,
                            'created_at' => $ts,
                            'updated_at' => $ts,
                        ];
                    }
                }
            }
            DB::table('appointment_medicament')->where('ID_RV', $appointment->ID_RV)->delete();
            if (!empty($medRows)) {
                DB::table('appointment_medicament')->insert($medRows);
            }

            // Save analyses grouped by request number (same idea as ordonnances):
            // an analyse may appear in several requests of one RDV, so rebuild the
            // pivot rows manually keyed by (analyse, request).
            $analyseRows = [];
            $analyseOrder = 0;
            if ($request->has('analyses')) {
                foreach ($request->input('analyses') as $an) {
                    $anId = $an['ID_Analyse'] ?? null;
                    if (!empty($anId)) {
                        $anNo = max(1, (int) ($an['analyse_no'] ?? 1));
                        $ts = $now->copy()->addMilliseconds($analyseOrder++);
                        $analyseRows["{$anId}_{$anNo}"] = [
                            'ID_RV' => $appointment->ID_RV,
                            'ID_Analyse' => $anId,
                            'analyse_no' => $anNo,
                            'created_at' => $ts,
                            'updated_at' => $ts,
                        ];
                    }
                }
            }
            DB::table('appointment_analyse')->where('ID_RV', $appointment->ID_RV)->delete();
            if (!empty($analyseRows)) {
                DB::table('appointment_analyse')->insert(array_values($analyseRows));
            }

            DB::commit();

            return response()->json([
                'success' => true,
                'message' => 'Détails du rendez-vous mis à jour avec succès',
            ]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            DB::rollBack();
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Exception $e) {
            DB::rollBack();
            Log::error("editAppointmentDetails error: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur lors de la mise à jour des détails',
            ], 500);
        }
    }

    /**
     * GET /api/appointments/{ID_RV}/last-info
     * Returns the last appointment (before this one) details: medicaments, analyses, case description, date.
     */
    public function getLastAppointmentInfo($ID_RV)
    {
        try {
            if (!is_numeric($ID_RV)) {
                return response()->json([
                    'success' => false,
                    'message' => 'Invalid appointment ID',
                ], 400);
            }

            $current = Appointment::find($ID_RV);
            if (!$current) {
                return response()->json([
                    'success' => false,
                    'message' => 'Appointment not found',
                ], 404);
            }

            $last = Appointment::where('ID_patient', $current->ID_patient)
                ->where('ID_RV', '!=', $ID_RV)
                ->where(function ($query) use ($current) {
                    $query->whereDate('appointment_date', '<', $current->appointment_date)
                          ->orWhere(function ($q) use ($current) {
                              $q->whereDate('appointment_date', '=', $current->appointment_date)
                                ->where('created_at', '<', $current->created_at);
                          });
                })
                // Only a visit that recorded something. Without this the panel
                // took whatever row came immediately before, no-shows included,
                // and then had nothing to display: of the last 892 appointments
                // that had a predecessor, 279 showed an empty "Dernier
                // rendez-vous" — and in 182 of those a real earlier visit
                // existed and was being hidden behind the blank one.
                ->recordedSomething()
                ->with([
                    'medicaments' => function ($q) {
                        $q->withPivot('dosage', 'frequence', 'duree', 'unite');
                    },
                    'analyses',
                    'caseDescription'
                ])
                ->orderBy('appointment_date', 'desc')
                ->orderBy('created_at', 'desc')
                ->first();

            if (!$last) {
                return response()->json([
                    'success' => false,
                    'message' => 'No previous appointment found',
                ], 404);
            }

            $data = [
                'date' => Carbon::parse($last->appointment_date)->format('d M Y'),
                'medicaments' => $last->medicaments->map(function ($med) {
                    return [
                        'id' => $med->ID_Medicament,
                        'name' => $med->name,
                        'dosage' => $med->pivot->dosage,
                        'frequence' => $med->pivot->frequence,
                        'duree' => $med->pivot->duree,
                    ];
                }),
                'analyses' => $last->analyses->map(fn($a) => [
                    'id' => $a->ID_Analyse,
                    'name' => $a->type_analyse,
                ]),
                'case_description' => optional($last->caseDescription)->case_description ?: 
                                     (optional($last->caseDescription)->notes ?: $last->diagnostic),
                'weight' => optional($last->caseDescription)->weight,
                'tall' => optional($last->caseDescription)->tall,
                'temperature' => optional($last->caseDescription)->temperature,
                'pulse' => optional($last->caseDescription)->pulse,
                'blood_pressure' => optional($last->caseDescription)->blood_pressure,
                'custom_measures_values' => optional($last->caseDescription)->custom_measures_values,
            ];

            return response()->json([
                'success' => true,
                'data' => $data,
            ]);
        } catch (\Exception $e) {
            Log::error("getLastAppointmentInfo error: " . $e->getMessage() . "\n" . $e->getTraceAsString());
            return response()->json([
                'success' => false,
                'message' => 'Server error',
            ], 500);
        }
    }

    /**
     * POST /api/appointments/update-price
     * Body: { appointment_id, price }
     */
    public function updatePrice(Request $request)
    {
        try {
            $validated = $request->validate([
                'appointment_id' => 'required|integer|exists:appointments,ID_RV',
                'price' => 'required|numeric|min:0',
                'medical_acts' => 'nullable|array',
            ]);

            $appointment = Appointment::findOrFail($validated['appointment_id']);
            $previousPrice = $appointment->payement;
            $appointment->payement = $validated['price'];

            if (array_key_exists('medical_acts', $validated)) {
                $appointment->medical_acts = $validated['medical_acts'];
            }

            $appointment->save();
            $this->logFinancialChange($appointment, 'payement', $previousPrice, $appointment->payement);
            
            // Clear statistics cache
            \Illuminate\Support\Facades\Cache::forget('dashboard_stats_v1');

            return response()->json([
                'success' => true,
                'message' => 'Price updated successfully',
                'price' => $appointment->payement,
                'medical_acts' => $appointment->medical_acts,
            ]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Exception $e) {
            Log::error("updatePrice error: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur mise à jour prix',
            ], 500);
        }
    }

    /**
     * GET /api/appointments/{id}/edit-data
     * Returns data necessary to edit an appointment (patient, case description, medicaments, analyses lists).
     */
    public function showEditData($id)
    {
        try {
            $appointment = Appointment::with(['patient', 'caseDescription', 'medicaments', 'analyses'])->findOrFail($id);
            // Only the columns the prescription UI actually needs — avoids shipping
            // ~5000 rows × all columns (incl. long composition/description text) per open.
            $availableMedicaments = Medicament::where('archived', false)
                ->selectRaw('DISTINCT ON (LOWER(name)) "ID_Medicament", name, type, type_category, is_favorite')
                ->orderByRaw('LOWER(name)')
                ->get();
            $availableAnalyses = Analysis::all();

            return response()->json([
                'success' => true,
                'data' => [
                    'appointment' => $appointment,
                    'available_medicaments' => $availableMedicaments,
                    'available_analyses' => $availableAnalyses,
                ],
            ]);
        } catch (\Exception $e) {
            Log::error("showEditData error: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur récupération données pour l’édition',
            ], 500);
        }
    }

    /**
     * GET /api/medicaments/search?q=...
     */
    public function searchMedicaments(Request $request)
    {
        try {
            $term = $request->get('q', '');
            $results = Medicament::where('name', 'like', '%' . $term . '%')
                ->get(['ID_Medicament as id', 'name as text']);

            return response()->json([
                'success' => true,
                'data' => $results,
            ]);
        } catch (\Exception $e) {
            Log::error("searchMedicaments error: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur recherche médicaments',
            ], 500);
        }
    }

    /**
     * GET /api/analyses/search?q=...
     */
    public function searchAnalyses(Request $request)
    {
        try {
            $term = $request->get('q', '');
            $results = Analysis::where('type_analyse', 'like', '%' . $term . '%')
                ->get(['ID_Analyse as id', 'type_analyse as text']);

            return response()->json([
                'success' => true,
                'data' => $results,
            ]);
        } catch (\Exception $e) {
            Log::error("searchAnalyses error: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur recherche analyses',
            ], 500);
        }
    }

    /**
     * Update the credit (rest) for an appointment.
     */
    public function updateCredit(Request $request)
    {
        $validated = $request->validate([
            'id_appointment' => 'required|integer|exists:appointments,ID_RV',
            'credit' => 'required|numeric|min:0',
        ]);

        $appointment = Appointment::with('patient')->findOrFail($validated['id_appointment']);
        $previousCredit = $appointment->credit;
        $appointment->credit = $validated['credit'];
        $appointment->save();
        $this->logFinancialChange($appointment, 'credit', $previousCredit, $appointment->credit);

        // Notify when the patient still owes money so the debt isn't forgotten.
        if ((float) $validated['credit'] > 0) {
            $patientName = $appointment->patient->name
                ?? trim(($appointment->patient->first_name ?? '') . ' ' . ($appointment->patient->last_name ?? ''))
                ?: 'Patient';
            AppNotification::record(
                'credit',
                'Crédit impayé',
                "{$patientName} doit {$validated['credit']} DH.",
                'warning',
                "/appointments/{$appointment->ID_RV}",
                ['appointment_id' => $appointment->ID_RV, 'amount' => $validated['credit']],
            );
        }

        // Clear statistics cache
        \Illuminate\Support\Facades\Cache::forget('dashboard_stats_v1');

        return response()->json([
            'success' => true,
            'message' => 'Crédit mis à jour avec succès',
        ]);
    }

    /**
     * POST /api/appointments (create a new appointment) — simpler version
     */
    /**
     * Le cabinet est-il ferme ce jour-la ?
     *
     * Le controle vit ici, cote serveur, et pas seulement dans l'interface :
     * masquer un bouton n'empeche pas un appel direct a l'API, et une prise de
     * rendez-vous un jour de conge se decouvre le jour meme, en salle d'attente.
     */
    private function closedDayResponse($date)
    {
        if (!$date) {
            return null;
        }
        try {
            $day = Carbon::parse($date)->toDateString();
        } catch (\Throwable $e) {
            return null;
        }

        $closed = \App\Http\Controllers\ClosedDayController::isClosed($day);
        if (!$closed) {
            return null;
        }

        $label = Carbon::parse($day)->locale('fr')->isoFormat('dddd D MMMM YYYY');
        $reason = $closed->reason ? " ({$closed->reason})" : '';

        return response()->json([
            'success' => false,
            'closed_day' => true,
            'date' => $day,
            'reason' => $closed->reason,
            'message' => "Le cabinet est ferme le {$label}{$reason}. Choisissez une autre date.",
        ], 422);
    }

    public function storeV1(Request $request)
{
    try {
        $validated = $request->validate([
            'patient_id' => 'required|integer|exists:patients,ID_patient',
            'type' => 'required|string|in:Consultation,Control',
            'appointment_date' => 'required|date|after_or_equal:today',
            'notes' => 'nullable|string|max:1000',
        ]);

        if ($closed = $this->closedDayResponse($validated['appointment_date'])) {
            return $closed;
        }

        $patient = Patient::where('ID_patient', $validated['patient_id'])
            ->where('archived', false)
            ->first();

        if (!$patient) {
            return response()->json([
                'success' => false,
                'message' => 'Patient non trouvé ou archivé',
            ], 404);
        }

        $userId = auth('sanctum')->id();
        $userSettings = $userId ? \DB::table('user_settings')->where('user_id', $userId)->first() : null;
        $isConsultation = $validated['type'] === 'Consultation';
        $payment = $isConsultation
            ? ($userSettings->default_consultation_price ?? 250)
            : ($userSettings->default_control_price ?? 0);
        $credit = 0;

        $appointment = Appointment::create([
            'ID_patient' => $validated['patient_id'],
            'type' => $validated['type'],
            'appointment_date' => $validated['appointment_date'],
            'status' => 'Programmé',
            'mutuelle' => strtoupper($patient->mutuelle ?? '') === 'ONE',
            'payement' => $payment,
            'credit' => $credit,
            'notes' => $validated['notes'] ?? null,
        ]);

        // Clear statistics cache
        \Illuminate\Support\Facades\Cache::forget('dashboard_stats_v1');

        return response()->json([
            'success' => true,
            'message' => 'Rendez-vous créé avec succès',
            'appointment' => $appointment,
        ]);
    } catch (\Illuminate\Validation\ValidationException $e) {
        return response()->json([
            'success' => false,
            'message' => 'Validation failed',
            'errors' => $e->errors(),
        ], 422);
    } catch (\Exception $e) {
        Log::error("storeV1 error: " . $e->getMessage());
        return response()->json([
            'success' => false,
            'message' => 'Erreur création rendez-vous',
        ], 500);
    }
}


    /**
     * POST /api/appointments (create — full version)
     */
public function store(Request $request)
{
    try {
        $validator = Validator::make($request->all(), [
            'patient_id' => 'required|exists:patients,ID_patient',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Le patient sélectionné n\'existe pas',
                'errors' => $validator->errors(),
            ], 422);
        }

        if ($closed = $this->closedDayResponse($request->input('appointment_date'))) {
            return $closed;
        }

        $validated = $request->validate([
            'patient_id' => 'required|exists:patients,ID_patient',
            'appointment_type' => 'required|in:consultation,controle',
            'appointment_date_hidden' => 'required|date_format:Y-m-d',
            'patient_notes' => 'nullable|string',
            'mutuelle' => 'nullable|string', // added this line
        ]);

        $patient = Patient::find($validated['patient_id']);
        if (!$patient) {
            return response()->json([
                'success' => false,
                'message' => 'Patient introuvable',
            ], 404);
        }

        $formattedDate = Carbon::createFromFormat('Y-m-d', $validated['appointment_date_hidden'])
            ->setTime(12, 0, 0);

        // Load default prices from user settings
        $userId = auth('sanctum')->id();
        $userSettings = $userId ? \DB::table('user_settings')->where('user_id', $userId)->first() : null;
        $isConsultation = $validated['appointment_type'] === 'consultation';
        $defaultPayment = $isConsultation
            ? ($userSettings->default_consultation_price ?? 250)
            : ($userSettings->default_control_price ?? 0);

        $appointment = Appointment::create([
            'ID_patient' => $validated['patient_id'],
            'type' => $isConsultation ? 'Consultation' : 'Control',
            'appointment_date' => $formattedDate,
            'diagnostic' => '',
            'status' => 'Programmé',
            'mutuelle' => strtolower($validated['mutuelle'] ?? '') === 'one',
            'payement' => $defaultPayment,
            'credit' => 0,
        ]);

        if (!empty($validated['patient_notes'])) {
            $patient->notes = $validated['patient_notes'];
            $patient->save();
        }

        AppNotification::record(
            'appointment',
            'Nouveau rendez-vous',
            "{$patient->name} — " . $formattedDate->format('d/m/Y') . ' (' . $appointment->type . ').',
            'info',
            "/appointments/{$appointment->ID_RV}",
            ['appointment_id' => $appointment->ID_RV],
        );

        // Clear statistics cache
        \Illuminate\Support\Facades\Cache::forget('dashboard_stats_v1');

        return response()->json([
            'success' => true,
            'message' => 'Rendez-vous ajouté avec succès pour ' . $patient->name,
            'appointment' => $appointment,
        ]);

    } catch (\Exception $e) {
        Log::error("store error: " . $e->getMessage());
        return response()->json([
            'success' => false,
            'message' => 'Erreur lors de la création du rendez-vous',
        ], 500);
    }
}

    /**
     * POST /api/appointments/{id}/add-control
     * Adds a "control" appointment. Uses the provided date or defaults to 3 months ahead (skipping Sunday).
     */
    public function addControl(Request $request, $id)
    {
        try {
            $patient = Patient::findOrFail($id);

            if ($request->filled('date')) {
                $date = Carbon::parse($request->input('date'));
            } else {
                $date = Carbon::today()->addMonths(3);
                if ($date->isSunday()) {
                    $date->addDay();
                }
                // Un controle place automatiquement saute les jours fermes.
                $guard = 0;
                while (\App\Http\Controllers\ClosedDayController::isClosed($date->toDateString()) && $guard++ < 30) {
                    $date->addDay();
                }
            }

            if ($closed = $this->closedDayResponse($date->toDateString())) {
                return $closed;
            }

            $appointment = Appointment::create([
                'ID_patient' => $patient->ID_patient,
                'appointment_date' => $date,
                'type' => 'Control',
                'status' => 'Programmé',
            ]);

            // Clear statistics cache
            \Illuminate\Support\Facades\Cache::forget('dashboard_stats_v1');

            return response()->json([
                'success' => true,
                'message' => 'Rendez-vous de contrôle ajouté pour le ' . $date->format('d/m/Y'),
                'appointment' => $appointment,
            ]);
        } catch (\Exception $e) {
            Log::error("addControl error: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur ajout contrôle',
            ], 500);
        }
    }

    /**
     * GET /api/patients/search?term=...
     * Search patients for autocomplete
     */
    public function search(Request $request)
    {
        try {
            $term = $request->get('term', '');
            if (strlen($term) < 2) {
                return response()->json(['success' => true, 'data' => []]);
            }

            $patients = Patient::where('name', 'like', '%' . $term . '%')
                ->where('archived', false)
                ->select('ID_patient as id', 'name', 'phone_num as phone')
                ->limit(10)
                ->get();

            return response()->json([
                'success' => true,
                'data' => $patients,
            ]);
        } catch (\Exception $e) {
            Log::error("search patient error: " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur lors de la recherche de patients',
            ], 500);
        }
    }
    /**
 * PUT /api/appointments/{id}
 * Update an existing appointment
 */
public function update(Request $request, $id)
{
    try {
        $appointment = Appointment::findOrFail($id);

        $validated = $request->validate([
            'type' => 'nullable|string|in:Consultation,Control',
            'appointment_date' => 'nullable|date|after_or_equal:today',
            'diagnostic' => 'nullable|string|max:1000',
            'notes' => 'nullable|string|max:1000',
            'status' => 'nullable|string|in:Programmé,Salle dattente,En préparation,En consultation,Terminé,Annulé',
        ]);

        if (!empty($validated['appointment_date'])
            && $closed = $this->closedDayResponse($validated['appointment_date'])) {
            return $closed;
        }

        if (isset($validated['type'])) {
            $appointment->type = $validated['type'];
        }

        if (isset($validated['appointment_date'])) {
            $appointment->appointment_date = $validated['appointment_date'];
        }

        if (isset($validated['diagnostic'])) {
            $appointment->diagnostic = $validated['diagnostic'];
        }

        if (isset($validated['notes'])) {
            $appointment->notes = $validated['notes'];
        }

        if (isset($validated['status'])) {
            $appointment->status = $validated['status'];
        }

        $appointment->save();

        // Clear statistics cache
        \Illuminate\Support\Facades\Cache::forget('dashboard_stats_v1');

        return response()->json([
            'success' => true,
            'message' => 'Rendez-vous mis à jour avec succès',
            'appointment' => $appointment,
        ]);
    } catch (\Illuminate\Validation\ValidationException $e) {
        return response()->json([
            'success' => false,
            'message' => 'Validation failed',
            'errors' => $e->errors(),
        ], 422);
    } catch (\Exception $e) {
        Log::error("updateAppointment error: " . $e->getMessage());
        return response()->json([
            'success' => false,
            'message' => 'Erreur lors de la mise à jour du rendez-vous',
        ], 500);
    }
}

/**
 * DELETE /api/appointments/{id}
 * Delete an appointment
 */
public function destroy($id)
{
    try {
        $appointment = Appointment::findOrFail($id);
        $appointment->delete();

        // Clear statistics cache
        \Illuminate\Support\Facades\Cache::forget('dashboard_stats_v1');

        return response()->json([
            'success' => true,
            'message' => 'Rendez-vous supprimé avec succès',
        ]);
    } catch (\Exception $e) {
        Log::error("deleteAppointment error: " . $e->getMessage());
        return response()->json([
            'success' => false,
            'message' => 'Erreur lors de la suppression du rendez-vous',
        ], 500);
    }
}




public function quickAddAppointment(Request $request)
{
    try {
        $validated = $request->validate([
            'patient_id' => 'required|integer|exists:patients,ID_patient',
            'days_from_now' => 'required|integer|min:0',
        ]);

        if ($closed = $this->closedDayResponse(
            Carbon::today()->addDays((int) $validated['days_from_now'])->toDateString())) {
            return $closed;
        }

        $patient = Patient::where('ID_patient', $validated['patient_id'])
            ->where('archived', false)
            ->first();

        if (!$patient) {
            return response()->json([
                'success' => false,
                'message' => 'Patient non trouvé ou archivé',
            ], 404);
        }

        // Calculate the appointment date
        $appointmentDate = Carbon::today()->addDays($validated['days_from_now']);

        // Skip Saturday (6) and Sunday (0)
        while (in_array($appointmentDate->dayOfWeek, [Carbon::SUNDAY])) {
            $appointmentDate->addDay();
        }

        $userId = auth('sanctum')->id();
        $userSettings = $userId ? \DB::table('user_settings')->where('user_id', $userId)->first() : null;
        $controlPayment = $userSettings->default_control_price ?? 0;

        $appointment = Appointment::create([
            'ID_patient' => $patient->ID_patient,
            'type' => 'Control',
            'appointment_date' => $appointmentDate->toDateString(),
            'status' => 'Programmé',
            'mutuelle' => false,
            'payement' => $controlPayment,
            'notes' => null,
        ]);

        // Clear statistics cache
        \Illuminate\Support\Facades\Cache::forget('dashboard_stats_v1');

        return response()->json([
            'success' => true,
            'message' => 'Rendez-vous de contrôle ajouté avec succès',
            'appointment' => $appointment,
        ]);
    } catch (\Illuminate\Validation\ValidationException $e) {
        return response()->json([
            'success' => false,
            'message' => 'Validation failed',
            'errors' => $e->errors(),
        ], 422);
    } catch (\Exception $e) {
        Log::error("quickAddAppointment error: " . $e->getMessage());
        return response()->json([
            'success' => false,
            'message' => 'Erreur création rendez-vous',
        ], 500);
    }
}

public function countAppointmentsByDate($date)
{
    try {
        // Make sure the date format is valid
        $parsedDate = \Carbon\Carbon::createFromFormat('Y-m-d', $date);

        // Count appointments for that day
        $count = Appointment::whereDate('appointment_date', $parsedDate)->count();

        return response()->json([
            'success' => true,
            'date' => $parsedDate->format('Y-m-d'),
            'count' => $count,
        ]);
    } catch (\Exception $e) {
        Log::error("countAppointmentsByDate error: " . $e->getMessage());
        return response()->json([
            'success' => false,
            'message' => 'Erreur lors du calcul du nombre de rendez-vous',
        ], 500);
    }
}

/**
 * GET /api/patients/{patientId}/case-history
 * All non-empty case descriptions of the patient, across every appointment,
 * each with its appointment date — used for the cumulative journal view.
 */
public function getCaseHistoryByPatient($patientId)
{
    try {
        if (!is_numeric($patientId)) {
            return response()->json(['success' => false, 'message' => 'Invalid patient ID'], 400);
        }

        $entries = Appointment::where('ID_patient', $patientId)
            ->whereHas('caseDescription', function ($q) {
                $q->whereNotNull('case_description')->where('case_description', '!=', '');
            })
            ->with('caseDescription')
            ->orderBy('appointment_date', 'desc')
            ->get()
            ->map(function ($appt) {
                return [
                    'ID_RV' => $appt->ID_RV,
                    'date' => Carbon::parse($appt->appointment_date)->format('d/m/Y'),
                    'case_description' => trim((string) optional($appt->caseDescription)->case_description),
                ];
            })
            ->filter(fn ($e) => $e['case_description'] !== '')
            ->values();

        return response()->json(['success' => true, 'data' => $entries]);
    } catch (\Exception $e) {
        Log::error("getCaseHistoryByPatient error: " . $e->getMessage());
        return response()->json(['success' => false, 'message' => 'Server error'], 500);
    }
}

public function getLastMedicamentsByPatient($patientId)
{
    try {
        if (!is_numeric($patientId)) {
            return response()->json([
                'success' => false,
                'message' => 'Invalid patient ID',
            ], 400);
        }

        // Get latest appointment that has medicaments
        $appointment = Appointment::where('ID_patient', $patientId)
            ->whereHas('medicaments')
            ->with(['medicaments' => function ($q) {
                $q->withPivot('dosage', 'frequence', 'duree', 'unite');
            }])
            ->orderBy('appointment_date', 'desc')
            ->first();

        if (!$appointment) {
            return response()->json([
                'success' => false,
                'message' => 'Aucune ordonnance trouvée pour ce patient',
            ], 404);
        }

        // Reformat medicaments nicely
        $medicaments = $appointment->medicaments->map(function ($med) {
            return [
                'id' => $med->ID_Medicament,
                'name' => $med->name,
                // The form, so a reprint derives the same unit as the visit did.
                'type' => $med->type,
                'type_category' => $med->type_category,
                'dosage' => $med->pivot->dosage,
                'frequence' => $med->pivot->frequence,
                'duree' => $med->pivot->duree,
                'unite' => $med->pivot->unite,
            ];
        });

        return response()->json([
            'success' => true,
            'appointment_id' => $appointment->ID_RV,
            'date' => $appointment->appointment_date,
            'medicaments' => $medicaments,
        ]);

    } catch (\Exception $e) {
        \Log::error("getLastMedicamentsByPatient error: " . $e->getMessage());

        return response()->json([
            'success' => false,
            'message' => 'Server error',
        ], 500);
    }
}

    /**
     * Distinct, most-recent case-description texts, used as the history source
     * for the inline auto-suggest in the case-description field.
     */
    public function caseDescriptionSuggestions(Request $request)
    {
        $rows = CaseDescription::query()
            ->whereNotNull('case_description')
            ->where('case_description', '!=', '')
            ->orderByDesc('updated_at')
            ->limit(500)
            ->pluck('case_description');

        $seen = [];
        $suggestions = [];
        foreach ($rows as $text) {
            $t = trim((string) $text);
            if ($t === '') {
                continue;
            }
            $key = mb_strtolower($t);
            if (isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $suggestions[] = $t;
            if (count($suggestions) >= 200) {
                break;
            }
        }

        return response()->json(['success' => true, 'data' => $suggestions]);
    }
}

<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use App\Models\User;
use App\Models\AppNotification;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rules\Password;

class SettingsController extends Controller
{
    // Get user settings
    public function getUserSettings(Request $request)
    {
        try {
            $userId = auth()->id();
            if (!$userId) {
                return response()->json(['success' => false, 'message' => 'Unauthenticated'], 401);
            }
            
            $settings = DB::table('user_settings')
                ->where('user_id', $userId)
                ->first();

            // Default settings if none exist
            if (!$settings) {
                $settings = [
                    'appointment_duration' => 30,
                    'working_hours_start' => '08:00',
                    'working_hours_end' => '18:00',
                    'working_days' => json_encode(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']),
                    'language' => 'fr',
                    'date_format' => 'DD/MM/YYYY',
                    'time_format' => '24h',
                    'email_notifications' => true,
                    'sms_reminders' => true,
                    'whatsapp_reminder_hour' => 11,
                    'custom_measures' => '[]',
                    'show_ddr' => true,
                    'case_autosuggest' => true,
                    'separate_dosage' => false,
                    'show_reimbursement' => true,
                    'completed_group_order' => 'control_first',
                    'default_consultation_price' => 250,
                    'default_control_price' => 0,
                    'default_control_days' => 90,
                    'medical_acts' => json_encode([
                        ['name' => 'Consultation',        'price' => 250],
                        ['name' => 'Contrôle',            'price' => 0],
                        ['name' => 'Aspiration',          'price' => 2000],
                        ['name' => 'CG',                  'price' => 0],
                        ['name' => 'Échographie pelvienne','price' => 400],
                        ['name' => 'Scopie',              'price' => 300],
                        ['name' => 'Hysteroscopie (hscp)','price' => 1500],
                        ['name' => 'Vaginisme',           'price' => 400],
                        ['name' => 'Biopsie du sein',     'price' => 700],
                        ['name' => 'Biopsie du col',      'price' => 700],
                        ['name' => 'Polype',              'price' => 500],
                        ['name' => 'Stérilet au cuivre',  'price' => 800],
                        ['name' => 'Stérilet hormonal',   'price' => 500],
                        ['name' => 'Échographie mammaire','price' => 400],
                        ['name' => 'Insémination',        'price' => 1000],
                    ]),
                ];
            }

            // OWASP A07 : l'état réel de la double authentification vit sur
            // users.two_factor_confirmed_at, pas dans user_settings. La
            // colonne user_settings.two_factor_enabled était un réglage
            // décoratif que personne ne lisait — l'UI affichait donc un
            // interrupteur de sécurité qui ne faisait rien. On renvoie
            // désormais l'état qui fait foi, en lecture seule (il ne se
            // change que via /api/user/two-factor/*).
            $settings = (array) $settings;
            $settings['two_factor_enabled'] = auth()->user()?->hasTwoFactorEnabled() ?? false;

            return response()->json([
                'success' => true,
                'data' => $settings
            ]);
        } catch (\Exception $e) {
            \Log::error('SettingsController@getUserSettings error: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur serveur'
            ], 500);
        }
    }

    // Update user settings
    public function updateUserSettings(Request $request)
    {
        try {
            $user = auth()->user();
            if (!$user) {
                return response()->json(['success' => false, 'message' => 'Unauthenticated'], 401);
            }
            $userId = $user->id;

            // Whitelist only known DB columns to avoid unknown field errors
            $allowed = [
                'appointment_duration', 'working_hours_start', 'working_hours_end',
                'working_days', 'max_appointments_per_day', 'allow_same_day_appointments',
                'email_notifications', 'sms_reminders', 'reminder_timing', 'whatsapp_reminder_hour', 'daily_summary_email',
                'language', 'date_format', 'time_format', 'dashboard_layout', 'default_view',
                'practice_name', 'specialization', 'license_number', 'address', 'phone',
                // 'two_factor_enabled' volontairement RETIRÉ de cette liste
                // blanche (OWASP A07) : la double authentification ne
                // s'active que par /api/user/two-factor/* après vérification
                // d'un code réel. La laisser modifiable ici permettait de
                // basculer un réglage de sécurité sans rien prouver.
                'practice_email', 'session_timeout', 'custom_measures',
                'ordonnance_background', 'ordonnance_layout', 'show_ddr', 'case_autosuggest',
                'separate_dosage', 'show_reimbursement', 'completed_group_order',
                'default_consultation_price', 'default_control_price', 'default_control_days', 'medical_acts',
                'facture_background', 'facture_layout', 'certificate_template', 'practice_city',
                'case_description_cumulative', 'certificate_background', 'certificate_layout',
                'analyse_background', 'analyse_layout', 'certificate_models'
            ];

            $data = [];
            foreach ($allowed as $field) {
                if ($request->has($field)) {
                    $data[$field] = $request->input($field);
                }
            }
            $data['user_id'] = $userId;

            // Handle arrays to JSON for DB query builder
            foreach (['custom_measures', 'ordonnance_layout', 'working_days', 'medical_acts', 'facture_layout', 'certificate_layout', 'analyse_layout', 'certificate_models'] as $jsonField) {
                if (isset($data[$jsonField])) {
                    if (is_array($data[$jsonField]) || is_object($data[$jsonField])) {
                        $data[$jsonField] = json_encode($data[$jsonField]);
                    } elseif (is_string($data[$jsonField])) {
                        // Validate it's a valid JSON string
                        json_decode($data[$jsonField]);
                        if (json_last_error() !== JSON_ERROR_NONE) {
                            $data[$jsonField] = '[]';
                        }
                    }
                }
            }

            // Cast booleans
            foreach (['email_notifications', 'sms_reminders', 'allow_same_day_appointments', 'daily_summary_email', 'show_ddr', 'case_autosuggest', 'case_description_cumulative'] as $boolField) {
                if (isset($data[$boolField])) {
                    $data[$boolField] = $data[$boolField] ? 1 : 0;
                }
            }

            \Log::info('Final data to save', ['custom_measures' => $data['custom_measures'] ?? 'NOT SET', 'ordonnance_layout' => $data['ordonnance_layout'] ?? 'NOT SET']);

            DB::table('user_settings')->updateOrInsert(
                ['user_id' => $userId],
                $data
            );

            \Log::info('Settings saved successfully for user ' . $userId);

            return response()->json([
                'success' => true,
                'message' => 'Paramètres mis à jour avec succès'
            ]);
        } catch (\Exception $e) {
            \Log::error('Settings update error: ' . $e->getMessage(), [
                'trace' => $e->getTraceAsString(),
                'line' => $e->getLine(),
                'file' => $e->getFile(),
            ]);
            return response()->json([
                'success' => false,
                'message' => 'Erreur serveur'
            ], 500);
        }
    }

    // Get all users (Admin only)
    public function getUsers(Request $request)
    {
        try {
            $users = User::select('id', 'name', 'email', 'role', 'permissions', 'created_at')
                ->get();

            return response()->json([
                'success' => true,
                'data' => $users
            ]);
        } catch (\Exception $e) {
            \Log::error('SettingsController@getUsers error: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur serveur'
            ], 500);
        }
    }

    // Create new user (Admin only)
    public function createUser(Request $request)
    {
        try {
            $validator = Validator::make($request->all(), [
                'name' => 'required|string|max:255',
                'email' => 'required|string|email|max:255|unique:users',
                'password' => ['required', 'string', Password::min(8)->uncompromised()],
                'role' => 'required|in:admin,doctor,nurse,receptionist'
            ]);

            if ($validator->fails()) {
                return response()->json([
                    'success' => false,
                    'errors' => $validator->errors()
                ], 422);
            }

            // 'role' n'est plus dans $fillable (OWASP A04) — assigné
            // explicitement après création, jamais via mass assignment.
            $user = User::create([
                'name' => $request->name,
                'email' => $request->email,
                'password' => Hash::make($request->password),
            ]);
            $user->role = $request->role;
            $user->save();

            AppNotification::record(
                'account',
                'Nouvel utilisateur',
                "{$user->name} ({$user->role}) a été ajouté.",
                'success',
                null,
                ['user_id' => $user->id],
            );

            return response()->json([
                'success' => true,
                'message' => 'Utilisateur créé avec succès',
                'data' => $user
            ]);
        } catch (\Exception $e) {
            \Log::error('SettingsController@createUser error: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur serveur'
            ], 500);
        }
    }

    // Update user (Admin only)
    public function updateUser(Request $request, $id)
    {
        try {
            $user = User::findOrFail($id);

            $validator = Validator::make($request->all(), [
                'name' => 'sometimes|string|max:255',
                'email' => 'sometimes|string|email|max:255|unique:users,email,' . $id,
                'role' => 'sometimes|in:admin,doctor,nurse,receptionist',
                'password' => ['sometimes', 'string', Password::min(8)->uncompromised()]
            ]);

            if ($validator->fails()) {
                return response()->json([
                    'success' => false,
                    'errors' => $validator->errors()
                ], 422);
            }

            // OWASP A04: prevent an admin from locking the practice out of
            // its own admin account — either by demoting themselves, or by
            // demoting the last remaining admin.
            if ($request->has('role') && $request->role !== 'admin' && $user->role === 'admin') {
                if ((int) $id === (int) auth()->id()) {
                    return response()->json([
                        'success' => false,
                        'message' => 'Vous ne pouvez pas retirer votre propre rôle administrateur.',
                    ], 422);
                }
                if (User::where('role', 'admin')->count() <= 1) {
                    return response()->json([
                        'success' => false,
                        'message' => 'Impossible de retirer le rôle du dernier administrateur.',
                    ], 422);
                }
            }

            if ($request->has('name')) $user->name = $request->name;
            if ($request->has('email')) $user->email = $request->email;
            if ($request->has('role')) $user->role = $request->role;
            if ($request->has('password')) $user->password = Hash::make($request->password);

            $user->save();

            return response()->json([
                'success' => true,
                'message' => 'Utilisateur mis à jour avec succès',
                'data' => $user
            ]);
        } catch (\Exception $e) {
            \Log::error('SettingsController@updateUser error: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur serveur'
            ], 500);
        }
    }

    // Delete user (Admin only)
    public function deleteUser(Request $request, $id)
    {
        try {
            $user = User::findOrFail($id);

            // OWASP A04: prevent an admin from deleting their own account,
            // or the last remaining admin account.
            if ((int) $id === (int) auth()->id()) {
                return response()->json([
                    'success' => false,
                    'message' => 'Vous ne pouvez pas supprimer votre propre compte.',
                ], 422);
            }
            if ($user->role === 'admin' && User::where('role', 'admin')->count() <= 1) {
                return response()->json([
                    'success' => false,
                    'message' => 'Impossible de supprimer le dernier administrateur.',
                ], 422);
            }

            $deletedName = $user->name;
            $user->delete();

            AppNotification::record(
                'account',
                'Utilisateur supprimé',
                "Le compte de {$deletedName} a été supprimé.",
                'warning',
            );

            return response()->json([
                'success' => true,
                'message' => 'Utilisateur supprimé avec succès'
            ]);
        } catch (\Exception $e) {
            \Log::error('SettingsController@deleteUser error: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur serveur'
            ], 500);
        }
    }

    // Update user permissions (Admin only)
    public function updateUserPermissions(Request $request, $id)
    {
        try {
            $user = User::findOrFail($id);

            $validator = Validator::make($request->all(), [
                'permissions' => 'required|array',
                'permissions.*' => 'string'
            ]);

            if ($validator->fails()) {
                return response()->json([
                    'success' => false,
                    'errors' => $validator->errors()
                ], 422);
            }

            $user->permissions = json_encode($request->permissions);
            $user->save();

            AppNotification::record(
                'account',
                'Permissions modifiées',
                "Les permissions de {$user->name} ont été mises à jour.",
                'info',
                null,
                ['user_id' => $user->id],
            );

            return response()->json([
                'success' => true,
                'message' => 'Permissions mises à jour avec succès',
                'data' => $user
            ]);
        } catch (\Exception $e) {
            \Log::error('SettingsController@updateUserPermissions error: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Erreur serveur'
            ], 500);
        }
    }

    // Upload Ordonnance Background
    public function uploadOrdonnanceBackground(Request $request)
    {
        try {
            $userId = auth()->id() ?? $request->user_id;
            if (!$userId) {
                return response()->json(['success' => false, 'message' => 'Non authentifié'], 401);
            }

            if (!$request->hasFile('background')) {
                return response()->json(['success' => false, 'message' => 'Aucun fichier reçu'], 400);
            }

            $request->validate([
                'background' => ['required', 'file', 'mimes:jpg,jpeg,png,webp,pdf', 'max:5120'],
            ]);

            $file = $request->file('background');
            \App\Support\UploadedFileGuard::assertRealMimeIn($file, [
                'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
            ]);
            $filename = 'ordonnance_bg_' . $userId . '_' . time() . '.' . $file->getClientOriginalExtension();
            $path = $file->storeAs('ordonnances', $filename, 'public');

            // Save to settings
            $url = "/storage/ordonnances/{$filename}";
            DB::table('user_settings')->updateOrInsert(
                ['user_id' => $userId],
                ['ordonnance_background' => $url, 'updated_at' => now()]
            );

            // Return the PROXY URL instead of direct storage link to avoid CORS
            return response()->json([
                'success' => true,
                'url' => url('/api/settings/ordonnance-background/' . $filename)
            ]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json(['success' => false, 'message' => $e->errors()], 422);
        } catch (\Exception $e) {
            \Log::error('SettingsController@uploadOrdonnanceBackground error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
        }
    }

    /**
     * Serve background image with CORS headers
     */
    public function serveOrdonnanceBackground($filename)
    {
        // basename() strips any path segment: this route is public, so never let a
        // crafted filename escape the ordonnances directory.
        $path = storage_path('app/public/ordonnances/' . basename($filename));

        if (!file_exists($path)) {
            abort(404);
        }

        $file = file_get_contents($path);
        $type = mime_content_type($path);

        return response($file)
            ->header('Content-Type', $type)
            ->header('Access-Control-Allow-Origin', '*')
            ->header('Access-Control-Allow-Methods', 'GET, OPTIONS')
            ->header('Access-Control-Allow-Headers', 'Origin, Content-Type, Accept, Authorization');
    }

    // Upload Facture Background
    public function uploadFactureBackground(Request $request)
    {
        try {
            $userId = auth()->id() ?? $request->user_id;
            if (!$userId) {
                return response()->json(['success' => false, 'message' => 'Non authentifié'], 401);
            }

            if (!$request->hasFile('background')) {
                return response()->json(['success' => false, 'message' => 'Aucun fichier reçu'], 400);
            }

            $request->validate([
                'background' => ['required', 'file', 'mimes:jpg,jpeg,png,webp,pdf', 'max:5120'],
            ]);

            $file = $request->file('background');
            \App\Support\UploadedFileGuard::assertRealMimeIn($file, [
                'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
            ]);
            $filename = 'facture_bg_' . $userId . '_' . time() . '.' . $file->getClientOriginalExtension();
            $path = $file->storeAs('factures', $filename, 'public');

            // Save to settings
            $url = "/storage/factures/{$filename}";
            DB::table('user_settings')->updateOrInsert(
                ['user_id' => $userId],
                ['facture_background' => $url, 'updated_at' => now()]
            );

            // Return the PROXY URL instead of direct storage link to avoid CORS
            return response()->json([
                'success' => true,
                'url' => url('/api/settings/facture-background/' . $filename)
            ]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json(['success' => false, 'message' => $e->errors()], 422);
        } catch (\Exception $e) {
            \Log::error('SettingsController@uploadFactureBackground error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
        }
    }

    /**
     * Serve facture background image with CORS headers
     */
    public function serveFactureBackground($filename)
    {
        $path = storage_path('app/public/factures/' . basename($filename));

        if (!file_exists($path)) {
            abort(404);
        }

        $file = file_get_contents($path);
        $type = mime_content_type($path);

        return response($file)
            ->header('Content-Type', $type)
            ->header('Access-Control-Allow-Origin', '*')
            ->header('Access-Control-Allow-Methods', 'GET, OPTIONS')
            ->header('Access-Control-Allow-Headers', 'Origin, Content-Type, Accept, Authorization');
    }

    // Upload Analyse Background
    public function uploadAnalyseBackground(Request $request)
    {
        try {
            $userId = auth()->id() ?? $request->user_id;
            if (!$userId) {
                return response()->json(['success' => false, 'message' => 'Non authentifié'], 401);
            }

            if (!$request->hasFile('background')) {
                return response()->json(['success' => false, 'message' => 'Aucun fichier reçu'], 400);
            }

            $request->validate([
                'background' => ['required', 'file', 'mimes:jpg,jpeg,png,webp,pdf', 'max:5120'],
            ]);

            $file = $request->file('background');
            \App\Support\UploadedFileGuard::assertRealMimeIn($file, [
                'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
            ]);
            $filename = 'analyse_bg_' . $userId . '_' . time() . '.' . $file->getClientOriginalExtension();
            $file->storeAs('analyses', $filename, 'public');

            $url = "/storage/analyses/{$filename}";
            DB::table('user_settings')->updateOrInsert(
                ['user_id' => $userId],
                ['analyse_background' => $url, 'updated_at' => now()]
            );

            return response()->json([
                'success' => true,
                'url' => url('/api/settings/analyse-background/' . $filename)
            ]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json(['success' => false, 'message' => $e->errors()], 422);
        } catch (\Exception $e) {
            \Log::error('SettingsController@uploadAnalyseBackground error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
        }
    }

    /**
     * Serve analyse background image with CORS headers
     */
    public function serveAnalyseBackground($filename)
    {
        $path = storage_path('app/public/analyses/' . basename($filename));

        if (!file_exists($path)) {
            abort(404);
        }

        $file = file_get_contents($path);
        $type = mime_content_type($path);

        return response($file)
            ->header('Content-Type', $type)
            ->header('Access-Control-Allow-Origin', '*')
            ->header('Access-Control-Allow-Methods', 'GET, OPTIONS')
            ->header('Access-Control-Allow-Headers', 'Origin, Content-Type, Accept, Authorization');
    }

    // Upload Certificate Background
    public function uploadCertificateBackground(Request $request)
    {
        try {
            $userId = auth()->id() ?? $request->user_id;
            if (!$userId) {
                return response()->json(['success' => false, 'message' => 'Non authentifié'], 401);
            }

            if (!$request->hasFile('background')) {
                return response()->json(['success' => false, 'message' => 'Aucun fichier reçu'], 400);
            }

            $request->validate([
                'background' => ['required', 'file', 'mimes:jpg,jpeg,png,webp,pdf', 'max:5120'],
            ]);

            $file = $request->file('background');
            \App\Support\UploadedFileGuard::assertRealMimeIn($file, [
                'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
            ]);
            $filename = 'certificate_bg_' . $userId . '_' . time() . '.' . $file->getClientOriginalExtension();
            $path = $file->storeAs('certificates', $filename, 'public');

            $url = "/storage/certificates/{$filename}";
            DB::table('user_settings')->updateOrInsert(
                ['user_id' => $userId],
                ['certificate_background' => $url, 'updated_at' => now()]
            );

            return response()->json([
                'success' => true,
                'url' => url('/api/settings/certificate-background/' . $filename)
            ]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json(['success' => false, 'message' => $e->errors()], 422);
        } catch (\Exception $e) {
            \Log::error('SettingsController@uploadCertificateBackground error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
        }
    }

    /**
     * Serve certificate background image with CORS headers
     */
    public function serveCertificateBackground($filename)
    {
        $path = storage_path('app/public/certificates/' . basename($filename));

        if (!file_exists($path)) {
            abort(404);
        }

        $file = file_get_contents($path);
        $type = mime_content_type($path);

        return response($file)
            ->header('Content-Type', $type)
            ->header('Access-Control-Allow-Origin', '*')
            ->header('Access-Control-Allow-Methods', 'GET, OPTIONS')
            ->header('Access-Control-Allow-Headers', 'Origin, Content-Type, Accept, Authorization');
    }
}

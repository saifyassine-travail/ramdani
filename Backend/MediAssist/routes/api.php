<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\AppointmentController;
use App\Http\Controllers\PatientController;
use App\Http\Controllers\MedicamentController;
use App\Http\Controllers\MedicamentReferenceController;
use App\Http\Controllers\StockController;
use App\Http\Controllers\MessageController;
use App\Http\Controllers\SetupController;
use App\Http\Controllers\AnalysisController;
use App\Http\Controllers\MedecinController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\CertificateController;
use App\Http\Controllers\ClosedDayController;
use App\Http\Controllers\CustomDocumentController;
use App\Http\Controllers\StatisticsController;
use App\Http\Controllers\ResearchCaseController;
use App\Http\Controllers\TwoFactorController;




Route::middleware(['api', 'auth:sanctum'])->group(function () {

    // APPOINTMENTS
    Route::prefix('appointments')->group(function () {
        Route::get('/{date?}', [AppointmentController::class, 'index']);
        Route::get('/monthly-counts/{yearMonth}', [AppointmentController::class, 'monthlyCounts']);
        Route::post('/update-status', [AppointmentController::class, 'updateStatus']);
        Route::post('/reorder', [AppointmentController::class, 'reorder']);
        Route::post('/toggle-mutuelle', [AppointmentController::class, 'toggleMutuelle']);
        // OWASP A04: financial actions were auth:sanctum only — any staff
        // role could set an arbitrary price or zero out a due payment.
        //
        // 'nurse' is included because in this practice reception records the
        // payment: excluding it did not protect anything, it just made the
        // work impossible. The server refused 76 price edits from one nurse
        // over three days (activity_logs, security.access_denied) and the UI
        // reported a generic error, so the amounts were simply lost and the
        // staff retried. The accountability that restriction was meant to
        // provide now comes from the audit entry each of these endpoints
        // writes (old value -> new value, who, when) — see
        // AppointmentController::logFinancialChange. update-status stays open
        // to all staff (queue management).
        Route::post('/toggle-free-consultation', [AppointmentController::class, 'toggleFreeConsultation'])->middleware('role:admin,doctor,nurse');
        Route::put('/{id}/details', [AppointmentController::class, 'editAppointmentDetails']);
        Route::get('/{id}/last-info', [AppointmentController::class, 'getLastAppointmentInfo']);
        Route::post('/update-price', [AppointmentController::class, 'updatePrice'])->middleware('role:admin,doctor,nurse');
        Route::post('/update-credit', [AppointmentController::class, 'updateCredit'])->middleware('role:admin,doctor,nurse');
        Route::get('/{id}/edit-data', [AppointmentController::class, 'showEditData']);
        Route::get('/search-medicaments', [AppointmentController::class, 'searchMedicaments']);
        Route::get('/search-analyses', [AppointmentController::class, 'searchAnalyses']);
        Route::post('/', [AppointmentController::class, 'store']);
        Route::post('/v1', [AppointmentController::class, 'storeV1']);
        Route::post('/{id}/add-control', [AppointmentController::class, 'addControl']);
        Route::put('/{id}', [AppointmentController::class, 'update']);
        Route::delete('/{id}', [AppointmentController::class, 'destroy']);
        Route::post('/quick-add', [AppointmentController::class, 'quickAddAppointment']);
        Route::get('/count/{date}', [AppointmentController::class, 'countAppointmentsByDate']);
        
    });

    Route::get('/patients/search', [AppointmentController::class, 'search']);
});

// Case-description auto-suggest history (kept out of the greedy appointments/{date?} prefix)
Route::get('/case-descriptions/suggestions', [AppointmentController::class, 'caseDescriptionSuggestions'])->middleware('auth:sanctum');

// PATIENTS
Route::prefix('patients')->middleware(['auth:sanctum', 'permission:patients'])->group(function () {
    Route::get('/', [PatientController::class, 'index']);          // GET list of patients (with pagination, supports ?archived=true)
    Route::get('/search', [PatientController::class, 'search']);   // GET /patients/search?term=...
    Route::get('/search-v2', [PatientController::class, 'searchV2']); // Optional lightweight search

    Route::post('/', [PatientController::class, 'store']);         // POST create new patient
    Route::get('/{id}', [PatientController::class, 'show']);       // GET single patient details
    Route::put('/{id}', [PatientController::class, 'update']);     // PUT full update
    Route::patch('/{id}/archive', [PatientController::class, 'archive']); // PATCH archive/unarchive
    Route::get('/{id}/last-medicaments', [AppointmentController::class, 'getLastMedicamentsByPatient']);
    Route::get('/{patientId}/case-history', [AppointmentController::class, 'getCaseHistoryByPatient']);
    // Patient Documents
    Route::prefix('{patientId}/documents')->group(function () {
        Route::get('/', [App\Http\Controllers\PatientDocumentController::class, 'index']);
        Route::post('/', [App\Http\Controllers\PatientDocumentController::class, 'store'])->middleware('throttle:heavy-upload');
        Route::get('/{documentId}/download', [App\Http\Controllers\PatientDocumentController::class, 'download']);
        Route::delete('/{documentId}', [App\Http\Controllers\PatientDocumentController::class, 'destroy']);
    });

    // AI-generated patient summary ("Résumé Intelligent du Dossier Patient", design §9)
    Route::prefix('{id}/summary')->middleware(['auth:sanctum', 'throttle:patient-summary'])->group(function () {
        Route::post('/', [App\Http\Controllers\PatientSummaryController::class, 'generate']);
        Route::get('/', [App\Http\Controllers\PatientSummaryController::class, 'show']);
        Route::delete('/', [App\Http\Controllers\PatientSummaryController::class, 'destroy']);
    });

});

// RESEARCH CASES (de-identified clinical case library — reference data, not patients)
Route::prefix('research-cases')->group(function () {
    Route::get('/', [ResearchCaseController::class, 'index']);
    Route::get('/{id}', [ResearchCaseController::class, 'show']);
});

// CIN card OCR (proxies to the internal extraction microservice, single host for mobile clients)
Route::post('/extract-cin', [App\Http\Controllers\CinExtractionController::class, 'extract'])->middleware(['auth:sanctum', 'throttle:heavy-upload']);

// MEDICAMENTS
Route::prefix("medicaments")->middleware(['auth:sanctum', 'permission:medicaments'])->controller(MedicamentController::class)->group(function () {
    Route::get("/search", "search");          // put search FIRST
    Route::get('/', 'index');
    Route::post('/', 'store');
    Route::put('{id}', 'update');             // keep this AFTER search
    Route::patch('{id}/archive', 'archive');
    Route::patch('{id}/restore', 'restore');
    Route::patch('{id}/favorite', 'toggleFavorite');
});

// MEDICAMENTS — base de référence nationale
// (schéma PostgreSQL med_ref : catalogue medicament.ma + listes CNSS / CNOPS).
// Chargée par scripts/med-scraper/load_postgres.sh ; absente, ces routes
// répondent « non disponible » sans casser le catalogue du cabinet.
Route::prefix('medicaments')->middleware(['auth:sanctum', 'permission:medicaments'])->controller(MedicamentReferenceController::class)->group(function () {
    Route::get('/reference/search', 'search');
    Route::get('/reference/coverage', 'coverage');
    Route::post('/reference/import', 'import')->middleware('throttle:bulk-import');
    Route::post('/reference/adopt', 'adopt');
    Route::get('{id}/remboursement', 'remboursement');
    Route::get('{id}/equivalents', 'equivalents');
});


// STOCK
Route::prefix('stock')->middleware(['auth:sanctum', 'permission:stock'])->controller(StockController::class)->group(function () {
    Route::get('/search', 'search');          // put search FIRST
    Route::get('/', 'index');
    Route::post('/', 'store');
    Route::put('{id}', 'update');             // keep this AFTER search
    Route::patch('{id}/archive', 'archive');
    Route::patch('{id}/restore', 'restore');
    Route::patch('{id}/adjust-quantity', 'adjustQuantity');
});


// MESSAGES (chat between users)
Route::prefix('messages')->middleware('auth:sanctum')->group(function () {
    Route::get('/users', [MessageController::class, 'users']);
    Route::get('/conversations', [MessageController::class, 'conversations']);
    Route::get('/unread-count', [MessageController::class, 'unreadCount']);
    Route::delete('/conversation/{partnerId}', [MessageController::class, 'destroyConversation']);
    Route::get('/{userId}', [MessageController::class, 'index']);
    Route::post('/{userId}', [MessageController::class, 'store']);
    Route::delete('/{messageId}', [MessageController::class, 'destroy']);
    Route::patch('/{userId}/read', [MessageController::class, 'markRead']);
});


// ANALYSES
Route::prefix('analyses')->middleware(['auth:sanctum', 'permission:analyses'])->controller(AnalysisController::class)->group(function () {
    Route::get('/search', 'search');       // GET /api/analyses/search?term=... (before {id})
    Route::get('/', 'index');              // GET /api/analyses
    Route::post('/', 'store');             // POST /api/analyses
    Route::put('{id}', 'update');          // PUT /api/analyses/{id}
    Route::patch('{id}/archive', 'archive'); // PATCH /api/analyses/{id}/archive
    Route::patch('{id}/restore', 'restore'); // PATCH /api/analyses/{id}/restore
    Route::patch('{id}/favorite', 'toggleFavorite'); // PATCH /api/analyses/{id}/favorite
    Route::delete('{id}', 'destroy');      // DELETE /api/analyses/{id}
});

//MEDECIN DASHBOARD
Route::prefix('medecin')->middleware('auth:sanctum')->group(function () {
    Route::middleware('permission:medecin')->group(function () {
        Route::get('/dashboard', [MedecinController::class, 'dashboard']);
        Route::post('/update-status', [MedecinController::class, 'updateStatus']);
        Route::post('/navigate-patient', [MedecinController::class, 'navigatePatient']);
        Route::post('/return-to-consultation', [MedecinController::class, 'returnToConsultation']);
        Route::get('/appointments/{date}', [MedecinController::class, 'getAppointmentsByDate']);
    });

    // Statistics — separate permission key from the rest of /medecin/*.
    Route::middleware('permission:statistics')->group(function () {
        Route::get('/statistics', [StatisticsController::class, 'getDashboardStats']);
        Route::get('/statistics/chart-data', [StatisticsController::class, 'getChartData']);
        Route::get('/statistics/range', [StatisticsController::class, 'getAvailableRange']);
        Route::get('/statistics/appointments-detail', [StatisticsController::class, 'getAppointmentsDetail']);
    });
});


Route::get('/setup/status', [SetupController::class, 'status']);
Route::post('/setup/create-admin', [SetupController::class, 'createAdmin'])->middleware('throttle:account-security');

Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:login');
Route::post('/logout', [AuthController::class, 'logout'])->middleware('auth:sanctum');
Route::post('/logout-all', [AuthController::class, 'logoutAll'])->middleware(['auth:sanctum', 'throttle:account-security']);
Route::get('/user', [AuthController::class, 'user'])->middleware('auth:sanctum');
Route::put('/user/profile', [AuthController::class, 'updateProfile'])->middleware(['auth:sanctum', 'throttle:account-security']);

// DOUBLE AUTHENTIFICATION (OWASP A07)
// Deuxième étape de connexion : publique par nécessité (l'utilisateur n'a
// pas encore de token à ce stade), donc throttle serré — un code TOTP ne
// fait que 6 chiffres.
Route::post('/login/two-factor', [TwoFactorController::class, 'loginChallenge'])->middleware('throttle:two-factor');

Route::prefix('user/two-factor')->middleware(['auth:sanctum', 'throttle:account-security'])->controller(TwoFactorController::class)->group(function () {
    Route::post('/enroll', 'enroll');
    Route::post('/confirm', 'confirm');
    Route::delete('/', 'disable');
});



// Only ever called from the patient detail page (see Frontend/app/patients/[id]/page.tsx) — gated by the "patients" permission, not "letters".
Route::prefix('certificates')->middleware(['auth:sanctum', 'permission:patients'])->group(function () {
    Route::get('/patient/{patientId}', [CertificateController::class, 'index']);
    Route::get('/{certificate}', [CertificateController::class, 'show']);
    Route::post('/', [CertificateController::class, 'store']);
    Route::delete('/{certificate}', [CertificateController::class, 'destroy']);
});

Route::prefix('custom-documents')->middleware(['auth:sanctum', 'permission:letters'])->group(function () {
    Route::get('/', [CustomDocumentController::class, 'indexAll']);
    Route::get('/{customDocument}', [CustomDocumentController::class, 'show']);
    Route::post('/', [CustomDocumentController::class, 'store']);
    Route::put('/{customDocument}', [CustomDocumentController::class, 'update']);
    Route::delete('/{customDocument}', [CustomDocumentController::class, 'destroy']);
});

// SETTINGS
// Document-background images are served publicly (no auth): they load as <img>
// sources in prescriptions/invoices/certificates, and a browser image request can't
// carry the bearer token. The serve handlers stream a single file by name and set
// CORS headers (needed for PDF export). Uploads and settings stay authenticated.
Route::prefix('settings')->group(function () {
    Route::get('/ordonnance-background/{filename}', [App\Http\Controllers\SettingsController::class, 'serveOrdonnanceBackground']);
    Route::get('/facture-background/{filename}', [App\Http\Controllers\SettingsController::class, 'serveFactureBackground']);
    Route::get('/certificate-background/{filename}', [App\Http\Controllers\SettingsController::class, 'serveCertificateBackground']);
    Route::get('/analyse-background/{filename}', [App\Http\Controllers\SettingsController::class, 'serveAnalyseBackground']);
});
Route::prefix('settings')->middleware('auth:sanctum')->group(function () {
    // Read by the dashboard, appointment/consultation form, ordonnance printing
    // and the patient record screen — stays open to any authenticated user
    // regardless of "settings" permission, or all of those break.
    Route::get('/', [App\Http\Controllers\SettingsController::class, 'getUserSettings']);

    Route::middleware('permission:settings')->group(function () {
        Route::put('/', [App\Http\Controllers\SettingsController::class, 'updateUserSettings']);
        Route::post('/upload-background', [App\Http\Controllers\SettingsController::class, 'uploadOrdonnanceBackground'])->middleware('throttle:heavy-upload');
        Route::post('/upload-facture-background', [App\Http\Controllers\SettingsController::class, 'uploadFactureBackground'])->middleware('throttle:heavy-upload');
        Route::post('/upload-certificate-background', [App\Http\Controllers\SettingsController::class, 'uploadCertificateBackground'])->middleware('throttle:heavy-upload');
        Route::post('/upload-analyse-background', [App\Http\Controllers\SettingsController::class, 'uploadAnalyseBackground'])->middleware('throttle:heavy-upload');
    });
});

// WHATSAPP REMINDER (Settings -> Rappels WhatsApp)
// Clinic-wide, not per-user, so it sits outside the /settings group that keys
// everything on the signed-in user. Reading is open to any authenticated user
// (the dashboard shows whether reminders are live); changing it, and anything
// that talks to Meta, needs the "settings" permission.
Route::prefix('whatsapp-reminder')->middleware('auth:sanctum')->group(function () {
    Route::get('/', [App\Http\Controllers\WhatsappReminderController::class, 'show']);

    Route::middleware('permission:settings')->group(function () {
        Route::put('/', [App\Http\Controllers\WhatsappReminderController::class, 'update']);
        Route::get('/preview', [App\Http\Controllers\WhatsappReminderController::class, 'preview']);
        // Writes to the clinic's WhatsApp Business Account — throttled because
        // Meta penalises repeated submissions of the same template.
        Route::post('/template/submit', [App\Http\Controllers\WhatsappReminderController::class, 'submitTemplate'])
            ->middleware('throttle:6,60');
    });
});

// USER MANAGEMENT (Admin only)
Route::prefix('users')->middleware(['auth:sanctum', 'role:admin'])->group(function () {
    Route::get('/', [App\Http\Controllers\SettingsController::class, 'getUsers']);
    Route::post('/', [App\Http\Controllers\SettingsController::class, 'createUser'])->middleware('throttle:account-security');
    Route::put('/{id}', [App\Http\Controllers\SettingsController::class, 'updateUser'])->middleware('throttle:account-security');
    Route::put('/{id}/permissions', [App\Http\Controllers\SettingsController::class, 'updateUserPermissions']);
    Route::delete('/{id}', [App\Http\Controllers\SettingsController::class, 'deleteUser']);
});

// ACTIVITY LOG & NOTIFICATIONS (admin only)
Route::middleware(['auth:sanctum', 'role:admin'])->group(function () {
    Route::get('/activity-logs', [App\Http\Controllers\ActivityController::class, 'logs']);
    Route::get('/notifications', [App\Http\Controllers\ActivityController::class, 'notifications']);
    Route::post('/notifications/read-all', [App\Http\Controllers\ActivityController::class, 'markAllRead']);
    Route::post('/notifications/{id}/read', [App\Http\Controllers\ActivityController::class, 'markRead']);
});

// Any authenticated user can self-report a page their OWN permission guard
// just blocked them from — not admin-only, since it's the non-admin who
// triggers it. The controller only accepts the report if the caller truly
// lacks that permission, so it can't be used to write arbitrary log entries.
Route::post('/security/log-page-access-denied', [App\Http\Controllers\ActivityController::class, 'reportPageAccessDenied'])
    ->middleware('auth:sanctum');

// BACKUP & GOOGLE DRIVE SYNC
// OWASP A04: was auth:sanctum only — any authenticated staff member (nurse,
// receptionist) could export/restore/delete a full database backup.
Route::prefix('backup')->middleware(['auth:sanctum', 'role:admin', 'throttle:backup-ops'])->group(function () {
    Route::post('/create', [App\Http\Controllers\BackupController::class, 'createBackup']);
    Route::get('/export', [App\Http\Controllers\BackupController::class, 'exportLocal']);
    Route::get('/list', [App\Http\Controllers\BackupController::class, 'listBackups']);
    Route::post('/restore', [App\Http\Controllers\BackupController::class, 'restoreBackup']);
    Route::delete('/{driveFileId}', [App\Http\Controllers\BackupController::class, 'deleteBackup']);
    Route::get('/history', [App\Http\Controllers\BackupController::class, 'backupHistory']);
});


// ACTUALITÉS MÉDICALES — agrégation des sources officielles marocaines
// (ANAM, CNSS, medicament.ma). Mise en cache 30 min côté serveur.
Route::get('/news', [App\Http\Controllers\NewsController::class, 'index'])->middleware('throttle:news-feed');

// JOURS DE FERMETURE — congés / absences du médecin.
// La lecture est ouverte (l'interface de prise de RDV doit griser ces jours) ;
// seul un compte médecin (role admin) peut fermer ou rouvrir une journée.
Route::prefix('closed-days')->controller(ClosedDayController::class)->group(function () {
    Route::get('/', 'index');
    Route::get('/impact/{date}', 'impact');
    Route::middleware(['auth:sanctum', 'role:admin'])->group(function () {
        Route::post('/', 'store');
        Route::delete('/{date}', 'destroy');
    });
});

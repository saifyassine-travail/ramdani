<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use App\Models\Appointment;
use App\Models\Patient;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class StatisticsController extends Controller
{
    public function getDashboardStats()
    {
        try {
            // Cache the expensive dashboard stats for 30 minutes
            // The file driver or redis driver will be used based on .env
            $stats = \Illuminate\Support\Facades\Cache::remember('dashboard_stats_v1', 60 * 30, function () {
                
                // 1. Basic Counts
                $totalPatients = Patient::count();
                $totalAppointments = Appointment::count();
                $appointmentsToday = Appointment::whereDate('appointment_date', Carbon::today())->count();
                $appointmentsThisMonth = Appointment::whereMonth('appointment_date', Carbon::now()->month)
                    ->whereYear('appointment_date', Carbon::now()->year)
                    ->count();

                // 1.1 Unpaid Amount (Credit)
                $totalUnpaid = Appointment::sum('credit') ?? 0;

                // 2. Appointment Trends (Optimized)
                // Daily (Last 30 Days) - Single Query
                $endDate = Carbon::now();
                $startDate = Carbon::now()->subDays(29);
                
                $dbDriver = config('database.default');
                $dailyDateExpr = $dbDriver === 'pgsql'
                    ? "appointment_date::date::text"
                    : "DATE(appointment_date)";

                $dailyData = Appointment::whereBetween('appointment_date', [$startDate->format('Y-m-d'), $endDate->format('Y-m-d')])
                    // Revenue counts ONLY completed ('Terminé') appointments — an unfinished
                    // appointment hasn't produced money yet. Count still spans all statuses.
                    ->selectRaw("{$dailyDateExpr} as date, COUNT(*) as count, SUM(CASE WHEN status = 'Terminé' THEN payement ELSE 0 END) as revenue")
                    ->groupBy('appointment_date')
                    ->orderBy('appointment_date', 'ASC')
                    ->get()
                    ->keyBy('date');

                $trends = ['daily' => [], 'monthly' => [], 'yearly' => []];
                $revenue = ['daily' => [], 'monthly' => []];

                // Fill in gaps for last 30 days
                for ($i = 29; $i >= 0; $i--) {
                    $date = Carbon::now()->subDays($i);
                    $dateKey = $date->format('Y-m-d');
                    $dayLabel = $date->format('d/m');
                    
                    $record = $dailyData->get($dateKey);
                    
                    $trends['daily'][] = [
                        'date' => $dayLabel,
                        'count' => $record ? $record->count : 0
                    ];
                    $revenue['daily'][] = [
                        'date' => $dayLabel,
                        'value' => $record ? (float)$record->revenue : 0
                    ];
                }

                // Monthly (Last 12 Months) - Single Query
                $dbDriver = config('database.default');
                $monthlySelect = $dbDriver === 'pgsql'
                    ? "EXTRACT(YEAR FROM appointment_date) as year, EXTRACT(MONTH FROM appointment_date) as month, COUNT(*) as count, SUM(CASE WHEN status = 'Terminé' THEN payement ELSE 0 END) as revenue"
                    : "YEAR(appointment_date) as year, MONTH(appointment_date) as month, COUNT(*) as count, SUM(CASE WHEN status = 'Terminé' THEN payement ELSE 0 END) as revenue";

                $monthlyData = Appointment::selectRaw($monthlySelect)
                    ->where('appointment_date', '>=', Carbon::now()->subMonths(11)->startOfMonth())
                    ->groupBy('year', 'month')
                    ->get();
                
                // Prepare quick lookup for monthly data
                $monthlyLookup = [];
                foreach ($monthlyData as $data) {
                    $key = $data->year . '-' . $data->month;
                    $monthlyLookup[$key] = $data;
                }

                for ($i = 11; $i >= 0; $i--) {
                    $date = Carbon::now()->subMonths($i);
                    $key = $date->year . '-' . $date->month;
                    $monthLabel = $date->format('M Y');
                    
                    $record = $monthlyLookup[$key] ?? null;

                    $trends['monthly'][] = [
                        'date' => $monthLabel,
                        'count' => $record ? $record->count : 0
                    ];
                    $revenue['monthly'][] = [
                        'date' => $monthLabel,
                        'value' => $record ? (float)$record->revenue : 0
                    ];
                }

                // Yearly (Last 5 Years) - Single Query
                $yearlySelect = $dbDriver === 'pgsql'
                    ? 'EXTRACT(YEAR FROM appointment_date) as year, COUNT(*) as count'
                    : 'YEAR(appointment_date) as year, COUNT(*) as count';

                $yearlyData = Appointment::selectRaw($yearlySelect)
                    ->where('appointment_date', '>=', Carbon::now()->subYears(4)->startOfYear())
                    ->groupBy('year')
                    ->pluck('count', 'year');

                for ($i = 4; $i >= 0; $i--) {
                    $year = Carbon::now()->subYears($i)->year;
                    $trends['yearly'][] = [
                        'date' => (string)$year,
                        'count' => $yearlyData[$year] ?? 0
                    ];
                }

                // 3. Demographics (Age Groups)
                // Use DB raw query for age calculation to avoid fetching all records
                // Adjust for PostgreSQL vs MySQL logic
                $ageSql = $dbDriver === 'pgsql' 
                    ? "EXTRACT(YEAR FROM age(CURRENT_DATE, birth_day))"
                    : "TIMESTAMPDIFF(YEAR, birth_day, CURDATE())";
                    
                $ageStats = Patient::selectRaw("
                    CASE 
                        WHEN {$ageSql} <= 18 THEN '0-18'
                        WHEN {$ageSql} <= 35 THEN '19-35'
                        WHEN {$ageSql} <= 50 THEN '36-50'
                        ELSE '50+' 
                    END as age_group, 
                    COUNT(*) as count
                ")
                ->whereNotNull('birth_day')
                ->groupBy('age_group')
                ->pluck('count', 'age_group');

                $ageGroups = [
                    ['name' => '0-18', 'value' => $ageStats['0-18'] ?? 0],
                    ['name' => '19-35', 'value' => $ageStats['19-35'] ?? 0],
                    ['name' => '36-50', 'value' => $ageStats['36-50'] ?? 0],
                    ['name' => '50+', 'value' => $ageStats['50+'] ?? 0],
                ];

                // 4. Pilotage du cabinet (indicateurs mesures)
                $insights = $this->buildPracticeInsights();

                return [
                    'kpi' => [
                        'total_patients' => $totalPatients,
                        'total_appointments' => $totalAppointments,
                        'appointments_today' => $appointmentsToday,
                        'appointments_month' => $appointmentsThisMonth,
                        'total_unpaid' => $totalUnpaid,
                    ],
                    'trends' => $trends,
                    'revenue' => $revenue,
                    'demographics' => $ageGroups,
                    'practice_insights' => $insights
                ];
            });

            return response()->json([
                'success' => true,
                'data' => $stats
            ]);

        } catch (\Exception $e) {
            \Log::error('StatisticsController@getDashboardStats error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
        }
    }

    /**
     * Pilotage du cabinet : des indicateurs calcules sur les donnees reelles.
     *
     * Remplace les anciens « insights predictifs », dont les taux de confiance
     * (85 %, 92 %, 95 %) etaient des constantes ecrites en dur et dont la
     * prevision etait annotee « mock data » dans le code. Afficher un chiffre
     * invente comme un resultat d'algorithme n'a pas sa place dans un outil
     * medical : tout ce qui suit est mesure, ou n'est pas affiche.
     */
    private function buildPracticeInsights(): array
    {
        $driver = config('database.default');
        $now = Carbon::now();

        // 30 derniers jours vs les 30 precedents, pour situer la tendance.
        $curFrom = $now->copy()->subDays(29)->startOfDay();
        $prevFrom = $now->copy()->subDays(59)->startOfDay();
        $prevTo = $now->copy()->subDays(30)->endOfDay();

        $cur = Appointment::whereBetween('appointment_date', [$curFrom->toDateString(), $now->toDateString()]);
        $curTotal = (clone $cur)->count();
        $prevTotal = Appointment::whereBetween('appointment_date', [$prevFrom->toDateString(), $prevTo->toDateString()])->count();

        // ── Charge par jour de semaine (0 = dimanche) ────────────────────
        $dowExpr = $driver === 'pgsql'
            ? "EXTRACT(DOW FROM appointment_date)"
            : "DAYOFWEEK(appointment_date) - 1";
        $dowRows = Appointment::whereBetween('appointment_date', [$now->copy()->subDays(89)->toDateString(), $now->toDateString()])
            ->selectRaw("{$dowExpr} AS dow, COUNT(*) AS n")
            ->groupBy('dow')
            ->pluck('n', 'dow');

        $dowLabels = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
        $byDay = [];
        for ($i = 0; $i < 7; $i++) {
            $byDay[] = ['label' => $dowLabels[$i], 'count' => (int) ($dowRows[$i] ?? $dowRows[(string) $i] ?? 0)];
        }
        $busiest = collect($byDay)->sortByDesc('count')->first();

        // ── Charge par heure (sur start_time quand il est renseigne) ─────
        $hourExpr = $driver === 'pgsql'
            ? "EXTRACT(HOUR FROM start_time)"
            : "HOUR(start_time)";
        $hourRows = Appointment::whereNotNull('start_time')
            ->whereBetween('appointment_date', [$now->copy()->subDays(89)->toDateString(), $now->toDateString()])
            ->selectRaw("{$hourExpr} AS h, COUNT(*) AS n")
            ->groupBy('h')
            ->pluck('n', 'h');

        $byHour = [];
        for ($h = 7; $h <= 20; $h++) {
            $byHour[] = ['label' => sprintf('%02dh', $h), 'count' => (int) ($hourRows[$h] ?? $hourRows[(string) $h] ?? 0)];
        }
        $peak = collect($byHour)->sortByDesc('count')->first();

        // ── Suivi des rendez-vous sur la periode ─────────────────────────
        $done = (clone $cur)->where('status', 'Terminé')->count();
        $cancelled = (clone $cur)->where('status', 'Annulé')->count();
        $closed = $done + $cancelled;
        $showRate = $closed > 0 ? round(100 * $done / $closed, 1) : null;

        // ── Argent : encaisse et impayes reellement en attente ───────────
        $collected = (float) ((clone $cur)->where('status', 'Terminé')->sum('payement'));
        $outstanding = (float) Appointment::where('credit', '>', 0)->sum('credit');
        $patientsWithCredit = Appointment::where('credit', '>', 0)->distinct('ID_patient')->count('ID_patient');

        // ── Patients a relancer : vus une fois, plus rien depuis 6 mois ──
        $sixMonths = $now->copy()->subMonths(6)->toDateString();
        $toRecall = Patient::where('archived', false)
            ->whereHas('Appointment', fn ($q) => $q->where('status', 'Terminé'))
            ->whereDoesntHave('Appointment', fn ($q) => $q->where('appointment_date', '>=', $sixMonths))
            ->count();

        // ── Fidelisation : part des patients revus au moins deux fois ────
        $seen = Patient::whereHas('Appointment', fn ($q) => $q->where('status', 'Terminé'))->count();
        $returning = Patient::whereHas('Appointment', fn ($q) => $q->where('status', 'Terminé'), '>=', 2)->count();
        $retention = $seen > 0 ? round(100 * $returning / $seen, 1) : null;

        // ── Actions : uniquement ce qui repose sur un chiffre mesure ─────
        $actions = [];
        if ($outstanding > 0) {
            $actions[] = [
                'tone' => 'warning',
                'label' => number_format($outstanding, 2, ',', ' ') . ' DH de crédit en attente',
                'detail' => $patientsWithCredit . ' patient(s) concerné(s) — à relancer au prochain passage.',
            ];
        }
        if ($toRecall > 0) {
            $actions[] = [
                'tone' => 'info',
                'label' => $toRecall . ' patient(s) sans visite depuis 6 mois',
                'detail' => 'Candidats à un rappel de contrôle.',
            ];
        }
        if ($showRate !== null && $showRate < 85 && $closed >= 10) {
            $actions[] = [
                'tone' => 'warning',
                'label' => 'Taux de présence de ' . $showRate . ' %',
                'detail' => $cancelled . ' annulation(s) sur 30 jours — un rappel la veille réduit ce chiffre.',
            ];
        }
        if ($busiest && $busiest['count'] > 0) {
            $actions[] = [
                'tone' => 'info',
                'label' => 'Pic d\'activité le ' . $busiest['label'] . ($peak && $peak['count'] > 0 ? ' vers ' . $peak['label'] : ''),
                'detail' => 'Mesuré sur les 90 derniers jours — utile pour placer les créneaux longs.',
            ];
        }

        return [
            'periode' => [
                'du' => $curFrom->toDateString(),
                'au' => $now->toDateString(),
                'jours' => 30,
            ],
            'kpis' => [
                [
                    'key' => 'volume',
                    'label' => 'Rendez-vous (30 j)',
                    'value' => $curTotal,
                    'unit' => null,
                    'previous' => $prevTotal,
                    'hint' => 'Comparé aux 30 jours précédents',
                ],
                [
                    'key' => 'presence',
                    'label' => 'Taux de présence',
                    'value' => $showRate,
                    'unit' => '%',
                    'previous' => null,
                    'hint' => $closed > 0
                        ? "{$done} honoré(s), {$cancelled} annulé(s)"
                        : 'Aucun rendez-vous clôturé sur la période',
                ],
                [
                    'key' => 'encaisse',
                    'label' => 'Encaissé (30 j)',
                    'value' => round($collected, 2),
                    'unit' => 'DH',
                    'previous' => null,
                    'hint' => 'Consultations terminées uniquement',
                ],
                [
                    'key' => 'fidelisation',
                    'label' => 'Patients revenus',
                    'value' => $retention,
                    'unit' => '%',
                    'previous' => null,
                    'hint' => $seen > 0 ? "{$returning} sur {$seen} patients vus" : 'Aucun patient vu',
                ],
            ],
            'charge_jour' => $byDay,
            'charge_heure' => $byHour,
            'actions' => $actions,
        ];
    }

    public function getAvailableRange()
    {
        try {
            $minYear = Appointment::min('appointment_date');
            $maxYear = Appointment::max('appointment_date');

            return response()->json([
                'success' => true,
                'min_year' => $minYear ? Carbon::parse($minYear)->year : Carbon::now()->year,
                'max_year' => $maxYear ? Carbon::parse($maxYear)->year : Carbon::now()->year,
            ]);
        } catch (\Exception $e) {
            \Log::error('StatisticsController@getAvailableRange error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
        }
    }

    /**
     * Paginated, filterable/sortable list of individual appointments for the
     * statistics page's detail table (as opposed to the aggregate chart data
     * above). Kept separate from getDashboardStats()/getChartData() so those
     * cached/aggregate endpoints stay untouched.
     */
    public function getAppointmentsDetail(Request $request)
    {
        try {
            // Whitelist of sortable columns -> actual SQL column reference.
            // Never let raw user input reach orderBy() directly.
            $sortableColumns = [
                'appointment_date' => 'appointments.appointment_date',
                'payement' => 'appointments.payement',
                'credit' => 'appointments.credit',
                'patient_name' => 'patients.first_name',
            ];

            $sortBy = $request->input('sort_by', 'appointment_date');
            if (!array_key_exists($sortBy, $sortableColumns)) {
                $sortBy = 'appointment_date';
            }

            $sortDir = strtolower((string) $request->input('sort_dir', 'desc'));
            if (!in_array($sortDir, ['asc', 'desc'], true)) {
                $sortDir = 'desc';
            }

            $perPage = (int) $request->input('per_page', 25);
            if ($perPage < 1) {
                $perPage = 25;
            }
            $perPage = min($perPage, 100); // cap to avoid abuse

            $query = Appointment::query()
                ->join('patients', 'patients.ID_patient', '=', 'appointments.ID_patient')
                ->select([
                    'appointments.ID_RV',
                    'appointments.appointment_date',
                    'appointments.type',
                    'appointments.status',
                    'appointments.diagnostic',
                    'appointments.payement',
                    'appointments.credit',
                    'patients.ID_patient as patient_id',
                    'patients.first_name as patient_first_name',
                    'patients.last_name as patient_last_name',
                ]);

            if ($request->filled('date_from')) {
                $query->whereDate('appointments.appointment_date', '>=', $request->input('date_from'));
            }
            if ($request->filled('date_to')) {
                $query->whereDate('appointments.appointment_date', '<=', $request->input('date_to'));
            }

            // Same status enum as used by AppointmentController elsewhere.
            $allowedStatuses = ['Programmé', 'Salle dattente', 'En préparation', 'En consultation', 'Terminé', 'Annulé'];
            if ($request->filled('status') && in_array($request->input('status'), $allowedStatuses, true)) {
                $query->where('appointments.status', $request->input('status'));
            }

            $allowedTypes = ['Consultation', 'Control'];
            if ($request->filled('type') && in_array($request->input('type'), $allowedTypes, true)) {
                $query->where('appointments.type', $request->input('type'));
            }

            if ($request->filled('search')) {
                $search = $request->input('search');
                $query->where(function ($q) use ($search) {
                    $q->where('patients.first_name', 'ILIKE', "%{$search}%")
                        ->orWhere('patients.last_name', 'ILIKE', "%{$search}%");
                });
            }

            if ($sortBy === 'patient_name') {
                $query->orderBy('patients.first_name', $sortDir)
                    ->orderBy('patients.last_name', $sortDir);
            } else {
                $query->orderBy($sortableColumns[$sortBy], $sortDir);
            }
            // Stable tiebreaker so equal sort keys don't reorder between pages.
            $query->orderBy('appointments.ID_RV', $sortDir);

            $appointments = $query->paginate($perPage)->withQueryString();

            return response()->json([
                'success' => true,
                'data' => $appointments,
            ]);
        } catch (\Exception $e) {
            \Log::error('StatisticsController@getAppointmentsDetail error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
        }
    }

    public function getChartData(Request $request)
    {
        try {
            $view = $request->input('view', 'year'); // 'year' or 'month'
            $target = $request->input('target'); // '2024' or '2024-03'

            $labels = [];
            $counts = [];
            $revenues = [];
            $credits = [];

            if ($view === 'year') {
                // Return monthly data for the specific year
                $year = $target;
                for ($m = 1; $m <= 12; $m++) {
                    $monthLabel = Carbon::create($year, $m, 1)->format('M');
                    
                    $data = Appointment::whereYear('appointment_date', $year)
                        ->whereMonth('appointment_date', $m)
                        ->selectRaw("SUM(CASE WHEN status = 'Terminé' THEN 1 ELSE 0 END) as count, SUM(CASE WHEN status = 'Terminé' THEN payement ELSE 0 END) as revenue, SUM(credit) as credit")
                        ->first();

                    $labels[] = $monthLabel;
                    $counts[] = $data->count ?? 0;
                    $revenues[] = $data->revenue ?? 0; 
                    $credits[] = $data->credit ?? 0;
                }
            } elseif ($view === 'month') {
                // Return daily data for the specific month
                $date = Carbon::parse($target);
                $year = $date->year;
                $month = $date->month;
                $daysInMonth = $date->daysInMonth;

                for ($d = 1; $d <= $daysInMonth; $d++) {
                    $dayLabel = str_pad($d, 2, '0', STR_PAD_LEFT);
                    
                    $data = Appointment::whereYear('appointment_date', $year)
                        ->whereMonth('appointment_date', $month)
                        ->whereDay('appointment_date', $d)
                        ->selectRaw("SUM(CASE WHEN status = 'Terminé' THEN 1 ELSE 0 END) as count, SUM(CASE WHEN status = 'Terminé' THEN payement ELSE 0 END) as revenue, SUM(credit) as credit")
                        ->first();

                    $labels[] = $dayLabel;
                    $counts[] = $data->count ?? 0;
                    $revenues[] = $data->revenue ?? 0;
                    $credits[] = $data->credit ?? 0;
                }
            }

            // Transform for frontend
            $chartData = [];
            foreach ($labels as $index => $label) {
                $chartData[] = [
                    'date' => $label,
                    'count' => $counts[$index],
                    'revenue' => $revenues[$index],
                    'credit' => $credits[$index]
                ];
            }

            return response()->json([
                'success' => true,
                'data' => $chartData
            ]);

        } catch (\Exception $e) {
            \Log::error('StatisticsController@getChartData error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
        }
    }
}

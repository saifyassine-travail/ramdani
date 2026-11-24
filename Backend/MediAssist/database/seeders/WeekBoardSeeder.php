<?php

namespace Database\Seeders;

use App\Models\Appointment;
use App\Models\CaseDescription;
use App\Models\Patient;
use Carbon\Carbon;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Database\Seeders\Concerns\FindsSimulationPatients;

/**
 * Remplit TOUTE LA SEMAINE EN COURS (lundi -> samedi) de patients virtuels,
 * là où TodayBoardSeeder ne remplit que la journée du jour :
 *
 *  - jours passés de la semaine  : consultations « Terminé » complètes
 *    (constantes, ordonnance, bilans, actes, encaissement / crédit) plus
 *    quelques « Annulé », pour que l'historique et les statistiques de la
 *    semaine soient crédibles ;
 *  - aujourd'hui                 : un plateau vivant réparti sur toutes les
 *    colonnes du tableau de bord (Programmé / Salle d'attente / En préparation
 *    / En consultation / Terminé / Annulé), avec tickets de file d'attente ;
 *  - jours à venir de la semaine : rendez-vous « Programmé ».
 *
 * Les dimanches et les jours de fermeture (`closed_days`) sont sautés.
 *
 * Ré-exécutable : ne supprime QUE les rendez-vous de la semaine rattachés à un
 * patient marqué « [SIMULATION] » — les vrais dossiers ne sont jamais touchés.
 * Les patients créés sont eux aussi marqués « [SIMULATION] » dans leurs notes,
 * et une partie des rendez-vous réutilise des patients de simulation existants
 * pour simuler des patients qui reviennent. Pas de dépendance Faker
 * (composer install tourne en --no-dev).
 *
 *   php artisan db:seed --class=WeekBoardSeeder --force
 */
class WeekBoardSeeder extends Seeder
{
    use FindsSimulationPatients;

    private array $maleFirstNames = [
        'Mohamed', 'Youssef', 'Ahmed', 'Hamza', 'Karim', 'Rachid', 'Omar', 'Said',
        'Younes', 'Mehdi', 'Anas', 'Bilal', 'Adil', 'Khalid', 'Nabil', 'Reda',
        'Ismail', 'Tarik', 'Amine', 'Hicham', 'Driss', 'Mustapha', 'Abdellah', 'Jamal',
    ];
    private array $femaleFirstNames = [
        'Fatima', 'Khadija', 'Amina', 'Meryem', 'Salma', 'Nadia', 'Zineb', 'Imane',
        'Samira', 'Hanane', 'Latifa', 'Karima', 'Naima', 'Sanaa', 'Loubna', 'Asmae',
        'Fatiha', 'Ghita', 'Souad', 'Hind', 'Rajae', 'Malika', 'Houda', 'Widad',
    ];
    private array $lastNames = [
        'Alaoui', 'Bennani', 'El Amrani', 'Chraibi', 'Idrissi', 'Tazi', 'Fassi',
        'Berrada', 'Kabbaj', 'Benjelloun', 'El Andaloussi', 'Chaoui', 'Lahlou',
        'Sqalli', 'El Khatib', 'Ouazzani', 'Benkirane', 'Slaoui', 'Zniber',
        'Bouazza', 'Mansouri', 'Ziani', 'Hajji', 'Boukili', 'Rifi', 'Amrani',
    ];

    /** diagnostic => [texte du cas, [[motif médicament, dosage, fréquence, durée]], [analyses], [actes]] */
    private array $cases = [
        'Syndrome grippal' => [
            'Fièvre à 38,6 °C, courbatures, toux sèche depuis 48 h. Auscultation pulmonaire libre.',
            [['DOLIPRANE 1 G, Comprimé sécable%', '1 cp', 'Matin:1,Midi:1,Soir:1;après repas', '5 jours'], ['VITAMINE C%', '1 cp', 'Matin:1', '10 jours']],
            [], [],
        ],
        'Hypertension artérielle - suivi' => [
            'Contrôle tensionnel, patient observant. Pas de céphalées ni d\'œdèmes. TA légèrement élevée.',
            [['AMLOR 5 MG%', '1 cp', 'Matin:1', '3 mois'], ['COVERSYL 5 MG%', '1 cp', 'Matin:1', '3 mois']],
            ['Ionogramme sanguin', 'Créatininémie', 'Bilan lipidique'], ['ECG'],
        ],
        'Diabète type 2 - suivi' => [
            'Suivi trimestriel. Glycémie capillaire à jeun 1,42 g/L. Bonne observance, régime à renforcer.',
            [['GLUCOPHAGE 850 MG%', '1 cp', 'Matin:1,Soir:1;après repas', '3 mois'], ['TAHOR 10 MG%', '1 cp', 'Soir:1', '3 mois']],
            ['Glycémie à jeun', 'HbA1c', 'Créatininémie'], ['Glycémie capillaire'],
        ],
        'Lombalgie aiguë' => [
            'Douleur lombaire basse après port de charge, sans irradiation ni signe neurologique.',
            [['VOLTARENE 50 MG%', '1 cp', 'Matin:1,Soir:1;après repas', '7 jours'], ['DOLIPRANE 1 G, Comprimé sécable%', '1 cp', 'Matin:1,Midi:1,Soir:1;après repas', '7 jours']],
            [], ['Injection'],
        ],
        'Angine érythémateuse' => [
            'Odynophagie, fièvre à 38,9 °C, amygdales érythémateuses sans exsudat. TDR positif.',
            [['AMOXIL 1 G%', '1 cp', 'Matin:1,Soir:1;après repas', '6 jours'], ['DOLIPRANE 1 G, Comprimé sécable%', '1 cp', 'Matin:1,Midi:1,Soir:1;après repas', '5 jours']],
            [], [],
        ],
        'Bronchite aiguë' => [
            'Toux productive depuis 5 jours, ronchi diffus à l\'auscultation, SpO2 conservée.',
            [['AUGMENTIN 1 G%', '1 sachet', 'Matin:1,Soir:1;après repas', '7 jours'], ['VENTOLINE 100%', '2 bouffées', 'Matin:2,Soir:2', '10 jours']],
            ['NFS', 'CRP'], ['Nébulisation'],
        ],
        'Gastro-entérite aiguë' => [
            'Diarrhée liquide et vomissements depuis 24 h, pas de signe de déshydratation sévère.',
            [['SMECTA%', '1 sachet', 'Matin:1,Midi:1,Soir:1;après repas', '3 jours'], ['SPASFON 80 MG%', '2 cp', 'Matin:2,Midi:2,Soir:2', '3 jours']],
            [], [],
        ],
        'Gastrite' => [
            'Épigastralgies post-prandiales, pyrosis. Pas de signe d\'alarme. Recherche H. pylori demandée.',
            [['INEXIUM%', '1 cp', 'Matin:1;avant repas', '1 mois']],
            ['Sérologie Helicobacter pylori', 'NFS'], [],
        ],
        'Cystite aiguë' => [
            'Brûlures mictionnelles et pollakiurie depuis 2 jours, apyrétique. BU positive.',
            [['AMOXIL 1 G%', '1 sachet', 'Soir:1', '1 jour'], ['SPASFON 80 MG%', '2 cp', 'Matin:2,Midi:2,Soir:2', '3 jours']],
            ['ECBU'], [],
        ],
        'Rhinite allergique' => [
            'Rhinorrhée claire, éternuements en salve, prurit oculaire saisonnier.',
            [['ZYRTEC 10 MG, Comprimé%', '1 cp', 'Soir:1', '1 mois']],
            ['IgE totales'], [],
        ],
        'Anémie ferriprive' => [
            'Asthénie, pâleur cutanéo-muqueuse. Bilan martial demandé.',
            [['TARDYFERON%', '1 cp', 'Matin:1', '3 mois']],
            ['NFS', 'Ferritinémie', 'Fer sérique'], [],
        ],
        'Bilan de santé annuel' => [
            'Bilan systématique, examen clinique sans particularité.',
            [],
            ['NFS', 'Glycémie à jeun', 'Bilan lipidique', 'TSH', 'Créatininémie'], ['ECG'],
        ],
        'Plaie superficielle de la main' => [
            'Plaie linéaire de 2 cm de la paume, propre. Parage et pansement réalisés. VAT à jour.',
            [['FUCIDINE%', '1 application', 'Matin:1,Soir:1;après repas', '7 jours']],
            [], ['Pansement'],
        ],
        'Renouvellement ordonnance' => [
            'Patient stable, renouvellement du traitement chronique.',
            [['KARDEGIC 75 MG%', '1 sachet', 'Midi:1;pendant repas', '3 mois'], ['TAHOR 20 MG%', '1 cp', 'Soir:1', '3 mois']],
            [], [],
        ],
    ];

    private array $actPrices = [
        'ECG' => 150, 'Glycémie capillaire' => 30, 'Injection' => 50,
        'Pansement' => 80, 'Nébulisation' => 100,
    ];

    private array $medCache = [];
    private array $analysisIds = [];
    /** @var int[] patients de simulation réutilisables (patients « qui reviennent ») */
    private array $returning = [];
    private array $usedToday = [];
    private int $created = 0;

    private function pick(array $a) { return $a[array_rand($a)]; }

    private function randFloat(float $min, float $max, int $dec = 1): float
    {
        return round($min + mt_rand() / mt_getrandmax() * ($max - $min), $dec);
    }

    public function run(): void
    {
        $today    = Carbon::today();
        $monday   = $today->copy()->startOfWeek();   // lundi
        $saturday = $monday->copy()->addDays(5);     // samedi

        $this->wipeWeek($monday, $saturday);

        $this->analysisIds = DB::table('analyses')->pluck('ID_Analyse', 'type_analyse')->toArray();
        $simulationIds = $this->simulationPatientIds(includeArchived: false);
        $this->returning = Patient::whereIn('ID_patient', $simulationIds)
            ->inRandomOrder()->limit(80)->pluck('ID_patient')->all();

        $closed = DB::table('closed_days')
            ->whereBetween('date', [$monday->toDateString(), $saturday->toDateString()])
            ->pluck('date')
            ->map(fn ($d) => Carbon::parse($d)->toDateString())
            ->all();

        for ($day = $monday->copy(); $day->lte($saturday); $day->addDay()) {
            if (in_array($day->toDateString(), $closed, true)) {
                $this->command?->warn('  ' . $day->format('D d/m') . ' : cabinet fermé, ignoré.');
                continue;
            }
            $this->usedToday = [];

            if ($day->lt($today)) {
                $n = $this->seedPastDay($day);
            } elseif ($day->eq($today)) {
                $n = $this->seedTodayBoard($day);
            } else {
                $n = $this->seedFutureDay($day);
            }

            $this->command?->info('  ' . $day->format('D d/m') . " : {$n} rendez-vous.");
        }

        $this->command?->info("Semaine du {$monday->toDateString()} au {$saturday->toDateString()} remplie : {$this->created} rendez-vous virtuels.");
    }

    /**
     * Ne supprime que ce que ce seeder (ou TodayBoardSeeder) a pu créer :
     * les rendez-vous de la semaine dont le patient porte « [SIMULATION] ».
     */
    private function wipeWeek(Carbon $from, Carbon $to): void
    {
        $simulationIds = $this->simulationPatientIds();

        $ids = Appointment::whereBetween('appointment_date', [$from->toDateString(), $to->toDateString()])
            ->whereIn('ID_patient', $simulationIds)
            ->pluck('ID_RV');

        if ($ids->isNotEmpty()) {
            CaseDescription::whereIn('ID_RV', $ids)->delete();
            DB::table('appointment_medicament')->whereIn('ID_RV', $ids)->delete();
            DB::table('appointment_analyse')->whereIn('ID_RV', $ids)->delete();
            Appointment::whereIn('ID_RV', $ids)->delete();
            $this->command?->warn("Ancienne semaine simulée effacée ({$ids->count()} rendez-vous).");
        }

        // patients de simulation devenus orphelins (run précédent interrompu)
        Patient::whereIn('ID_patient', $simulationIds)->whereDoesntHave('Appointment')->delete();
    }

    /** Journée déjà passée : tout est terminé, avec un ou deux désistements. */
    private function seedPastDay(Carbon $day): int
    {
        $slots = $this->slots($day, rand(11, 17));
        foreach ($slots as $i => $start) {
            $cancelled = rand(0, 11) === 0;
            $type = $this->pick(['Consultation', 'Consultation', 'Consultation', 'Control']);
            $patient = $this->patient();
            $appt = $this->appt($patient, $day, $type, $cancelled ? 'Annulé' : 'Terminé', $start);
            if ($cancelled) {
                continue;
            }
            $appt->queue_number = $i + 1;
            $appt->save();
            $this->completeVisit($appt, $type, $start);
        }

        return count($slots);
    }

    /** Aujourd'hui : un plateau vivant réparti sur toutes les colonnes. */
    private function seedTodayBoard(Carbon $day): int
    {
        // statut => nombre. « En préparation » et « En consultation » restent à 1
        // (le tableau de bord ne montre qu'un patient par box).
        $plan = [
            'Terminé'         => rand(7, 10),
            'Annulé'          => 2,
            'En consultation' => 1,
            'En préparation'  => 1,
            'Salle dattente'  => rand(6, 9),
            'Programmé'       => rand(12, 16),
        ];
        $order = ['Terminé' => 0, 'Annulé' => 1, 'En consultation' => 2, 'En préparation' => 3, 'Salle dattente' => 4, 'Programmé' => 5];

        $rows = [];
        foreach ($plan as $status => $n) {
            for ($i = 0; $i < $n; $i++) {
                $rows[] = $status;
            }
        }
        usort($rows, fn ($a, $b) => $order[$a] <=> $order[$b]);

        $slots = $this->slots($day, count($rows));
        $rows = array_slice($rows, 0, count($slots));
        $ticket = 0;

        foreach ($rows as $idx => $status) {
            $start = $slots[$idx];
            $type = $this->pick(['Consultation', 'Consultation', 'Consultation', 'Control']);
            $patient = $this->patient();
            $appt = $this->appt($patient, $day, $type, $status, $start);

            // Tout patient sorti de « Programmé » porte un ticket de file d'attente.
            if (in_array($status, ['Salle dattente', 'En préparation', 'En consultation', 'Terminé'], true)) {
                $appt->queue_number = ++$ticket;
                $appt->save();
            }

            if ($status === 'Terminé') {
                $this->completeVisit($appt, $type, $start);
            } elseif ($status === 'En consultation') {
                $appt->consultation_started_at = now()->subMinutes(rand(3, 18));
                $appt->save();
                $this->vitals($appt, null, $start);
            } elseif ($status === 'En préparation') {
                $this->vitals($appt, null, $start);
            }
        }

        return count($rows);
    }

    /** Jour à venir : uniquement des rendez-vous programmés. */
    private function seedFutureDay(Carbon $day): int
    {
        $slots = $this->slots($day, rand(8, 14));
        foreach ($slots as $start) {
            $type = $this->pick(['Consultation', 'Consultation', 'Consultation', 'Control']);
            $this->appt($this->patient(), $day, $type, 'Programmé', $start);
        }

        return count($slots);
    }

    /**
     * Créneaux de la journée, dans l'ordre : matinée 08:00 -> 12:40 et
     * après-midi 14:30 -> 18:10. Les rendez-vous sont répartis au prorata
     * entre les deux demi-journées et espacés régulièrement (pas arrondi à
     * 5 min), si bien qu'une journée chargée serre les créneaux au lieu de
     * déborder sur la nuit.
     */
    private function slots(Carbon $day, int $count): array
    {
        $windows = [[8 * 60, 280], [14 * 60 + 30, 220]]; // [début en minutes, durée]
        $total = array_sum(array_column($windows, 1));
        $slots = [];
        $left = max(1, $count);

        foreach ($windows as $i => [$from, $length]) {
            $n = $i === count($windows) - 1
                ? $left
                : min($left, (int) round($count * $length / $total));
            $left -= $n;
            if ($n <= 0) {
                continue;
            }
            $step = max(5, (int) (floor($length / $n / 5) * 5));
            for ($k = 0; $k < $n; $k++) {
                $slots[] = $day->copy()->startOfDay()->addMinutes($from + min($k * $step, $length));
            }
        }

        return $slots;
    }

    /** Consultation terminée : honoraires, constantes, ordonnance, bilans, actes. */
    private function completeVisit(Appointment $appt, string $type, Carbon $start): void
    {
        $diag = array_rand($this->cases);
        [$text, $meds, $analyses, $acts] = $this->cases[$diag];

        $fee = $type === 'Control' ? 0 : 250;
        $actRows = [];
        foreach ($acts as $a) {
            $price = $this->actPrices[$a] ?? 50;
            $actRows[] = ['name' => $a, 'price' => $price];
            $fee += $price;
        }
        $credit = ($fee > 0 && rand(0, 7) === 0) ? $this->pick([50, 100, 150]) : 0;

        $started = $start->copy()->addMinutes(rand(2, 15));
        $appt->forceFill([
            'diagnostic'              => $diag,
            'medical_acts'            => $actRows ?: null,
            'total_fee'               => $fee,
            'payement'                => max(0, $fee - $credit),
            'credit'                  => $credit,
            'consultation_started_at' => $started,
            'consultation_ended_at'   => $started->copy()->addMinutes(rand(8, 26)),
        ])->save();

        $this->vitals($appt, [$diag, $text], $start);

        foreach ($meds as [$pattern, $dosage, $freq, $duree]) {
            if ($id = $this->med($pattern)) {
                DB::table('appointment_medicament')->insert([
                    'ID_RV' => $appt->ID_RV, 'ID_Medicament' => $id,
                    'dosage' => null, 'frequence' => $freq, 'duree' => $duree,
                    'ordonnance_no' => 1, 'created_at' => $start, 'updated_at' => $start,
                ]);
            }
        }
        foreach ($analyses as $name) {
            if (isset($this->analysisIds[$name])) {
                DB::table('appointment_analyse')->insert([
                    'ID_RV' => $appt->ID_RV, 'ID_Analyse' => $this->analysisIds[$name],
                    'analyse_no' => 1, 'created_at' => $start, 'updated_at' => $start,
                ]);
            }
        }
    }

    /** Constantes : fiche complète si le diagnostic est connu, sinon relevé seul. */
    private function vitals(Appointment $appt, ?array $case, Carbon $start): void
    {
        [$diag, $text] = $case ?? [null, null];
        $fever = $text !== null && stripos($text, 'fièvre') !== false;

        CaseDescription::create([
            'case_description' => $text,
            'weight'           => $this->randFloat(48, 98),
            'tall'             => rand(152, 188),
            'pulse'            => rand(60, 98),
            'temperature'      => $fever ? $this->randFloat(38.2, 39.2) : $this->randFloat(36.4, 37.3),
            'blood_pressure'   => ($diag && str_contains($diag, 'Hypertension') ? rand(140, 162) : rand(105, 135)) . '/' . rand(65, 92),
            'spo2'             => rand(95, 100),
            'ID_RV'            => $appt->ID_RV,
            'created_at'       => $start, 'updated_at' => $start,
        ]);
    }

    private function appt(Patient $patient, Carbon $date, string $type, string $status, Carbon $start): Appointment
    {
        $appt = Appointment::create([
            'appointment_date' => $date->toDateString(),
            'type'             => $type,
            'status'           => $status,
            'mutuelle'         => (bool) $patient->mutuelle,
            'payement'         => 0,
            'ID_patient'       => $patient->ID_patient,
        ]);
        $appt->forceFill([
            'total_fee'  => $type === 'Control' ? 0 : 250,
            'start_time' => $start->toDateTimeString(),
            'created_at' => $start->copy()->subDays(rand(1, 12)),
        ])->save();
        $this->created++;

        return $appt;
    }

    /** Un patient qui revient (environ 40 %) ou un nouveau dossier virtuel. */
    private function patient(): Patient
    {
        if ($this->returning && rand(0, 9) < 4) {
            $candidates = array_values(array_diff($this->returning, $this->usedToday));
            if ($candidates) {
                $id = $this->pick($candidates);
                if ($p = Patient::find($id)) {
                    $this->usedToday[] = $id;

                    return $p;
                }
            }
        }
        $p = $this->makePatient();
        $this->returning[] = $p->ID_patient;
        $this->usedToday[] = $p->ID_patient;

        return $p;
    }

    private function makePatient(): Patient
    {
        $gender = rand(0, 1) ? 'Male' : 'Female';
        $first = $gender === 'Male' ? $this->pick($this->maleFirstNames) : $this->pick($this->femaleFirstNames);
        $last = $this->pick($this->lastNames);
        $birth = Carbon::now()->subYears(rand(4, 82))->subDays(rand(0, 364));
        $minor = $birth->diffInYears(now()) < 18;

        return Patient::create([
            'first_name'         => $first,
            'last_name'          => $last,
            'birth_day'          => $birth->toDateString(),
            'gender'             => $gender,
            'CIN'                => $minor ? null : $this->cin(),
            'guardian_cin'       => $minor ? $this->cin() : null,
            'guardian_relation'  => $minor ? $this->pick(['father', 'mother']) : null,
            'phone_num'          => $this->pick(['06', '07']) . rand(10000000, 99999999),
            'email'              => $minor ? null : strtolower(str_replace([' ', "'"], '', $first . '.' . $last)) . rand(1, 99) . '@gmail.com',
            'mutuelle'           => $this->pick([null, null, 'CNSS', 'CNOPS', 'CNSS', 'RMA Watanya']),
            'allergies'          => $this->pick([null, null, null, 'Pénicilline', 'Pollen', 'Iode']),
            'chronic_conditions' => $minor ? null : $this->pick([null, null, null, 'Hypertension artérielle', 'Diabète type 2', 'Asthme', 'Dyslipidémie']),
            'blood_type'         => $this->pick(['A+', 'A+', 'O+', 'O+', 'B+', 'AB+', 'O-', 'A-']),
            'notes'              => '[SIMULATION]',
            'archived'           => false,
        ]);
    }

    private function cin(): string
    {
        return $this->pick(['F', 'FA', 'FB', 'FC', 'BK', 'BE', 'AB', 'BH']) . rand(100000, 999999);
    }

    private function med(string $pattern): ?int
    {
        if (!array_key_exists($pattern, $this->medCache)) {
            $this->medCache[$pattern] = DB::table('medicaments')
                ->where('name', 'ilike', $pattern)
                ->where('archived', false)
                ->orderByRaw('length(name)')
                ->value('ID_Medicament');
        }

        return $this->medCache[$pattern];
    }
}

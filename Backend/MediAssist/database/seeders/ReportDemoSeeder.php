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
 * Fills every module of the app with believable demo content so each page
 * can be screenshotted for the project report: six months of consultation
 * history (vitals, ordonnances, bilans, actes, payments, credits), upcoming
 * appointments, the analyses catalogue, favourite medicines, stock, letters,
 * certificates, internal messages, notifications and closed days.
 *
 * All patients it creates are tagged "[SIMULATION]" in their notes, like
 * TodayBoardSeeder. Run TodayBoardSeeder first (it wipes today), then this.
 * No Faker dependency (composer install runs --no-dev).
 */
class ReportDemoSeeder extends Seeder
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

    /** diagnosis => [case text, [[medicine pattern, dosage, frequence, duree]], [analyses], [acts]] */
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
            ['Glycémie à jeun', 'HbA1c', 'Microalbuminurie', 'Créatininémie'], ['Glycémie capillaire'],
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
            'Asthénie, pâleur cutanéo-muqueuse. Ménorragies rapportées.',
            [['TARDYFERON%', '1 cp', 'Matin:1', '3 mois']],
            ['NFS', 'Ferritinémie', 'Fer sérique'], [],
        ],
        'Bilan de santé annuel' => [
            'Bilan systématique, examen clinique sans particularité.',
            [],
            ['NFS', 'Glycémie à jeun', 'Bilan lipidique', 'TSH', 'Créatininémie', 'Transaminases (ASAT/ALAT)'], ['ECG'],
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

    private array $analysesCatalogue = [
        'Hématologie'   => ['NFS', 'VS', 'Groupage sanguin ABO-Rh', 'TP / INR', 'Ferritinémie', 'Fer sérique'],
        'Biochimie'     => ['Glycémie à jeun', 'HbA1c', 'Créatininémie', 'Urée sanguine', 'Ionogramme sanguin',
                            'Bilan lipidique', 'Acide urique', 'Transaminases (ASAT/ALAT)', 'CRP', 'Microalbuminurie'],
        'Hormonologie'  => ['TSH', 'T4 libre', 'Beta-HCG', 'Vitamine D (25-OH)'],
        'Microbiologie' => ['ECBU', 'Coproculture', 'Prélèvement de gorge'],
        'Sérologie'     => ['Sérologie Helicobacter pylori', 'Sérologie hépatite B (AgHBs)', 'Sérologie VIH', 'IgE totales'],
        'Radiologie'    => ['Radiographie thoracique (face)', 'Échographie abdominale', 'Radiographie du rachis lombaire'],
    ];

    private array $favourites = [
        'DOLIPRANE 1 G, Comprimé sécable%', 'AMOXIL 1 G%', 'AUGMENTIN 1 G%', 'GLUCOPHAGE 850 MG%', 'AMLOR 5 MG%',
        'COVERSYL 5 MG%', 'VOLTARENE 50 MG%', 'SPASFON 80 MG%', 'SMECTA%', 'INEXIUM%', 'ZYRTEC 10 MG, Comprimé%',
        'VENTOLINE 100%', 'TAHOR 10 MG%', 'KARDEGIC 75 MG%',
    ];

    private array $medCache = [];
    private array $analysisIds = [];

    private function pick(array $a) { return $a[array_rand($a)]; }
    private function randFloat(float $min, float $max, int $dec = 1): float
    {
        return round($min + mt_rand() / mt_getrandmax() * ($max - $min), $dec);
    }

    public function run(): void
    {
        mt_srand(2026);
        DB::transaction(function () {
            $this->seedSettings();
            $this->seedAnalyses();
            $this->seedFavourites();
            $this->seedHistory();
            $this->enrichExistingPatients();
            $this->seedStock();
            $this->seedLetters();
            $this->seedMessages();
            $this->seedNotifications();
            $this->seedClosedDays();
        });
        $this->command?->info('Report demo data seeded.');
    }

    private function seedSettings(): void
    {
        DB::table('user_settings')->update([
            'medical_acts' => json_encode([
                ['name' => 'ECG', 'price' => 150],
                ['name' => 'Glycémie capillaire', 'price' => 30],
                ['name' => 'Injection', 'price' => 50],
                ['name' => 'Pansement', 'price' => 80],
                ['name' => 'Nébulisation', 'price' => 100],
            ]),
            'default_control_price' => 0,
        ]);
    }

    private function seedAnalyses(): void
    {
        $favs = ['NFS', 'Glycémie à jeun', 'HbA1c', 'Bilan lipidique', 'CRP', 'TSH', 'ECBU', 'Créatininémie'];
        foreach ($this->analysesCatalogue as $dept => $names) {
            foreach ($names as $name) {
                $id = DB::table('analyses')->where('type_analyse', $name)->value('ID_Analyse');
                if (!$id) {
                    $id = DB::table('analyses')->insertGetId([
                        'type_analyse' => $name,
                        'departement'  => $dept,
                        'archived'     => false,
                        'is_favorite'  => in_array($name, $favs, true),
                        'created_at'   => now(), 'updated_at' => now(),
                    ], 'ID_Analyse');
                }
                $this->analysisIds[$name] = $id;
            }
        }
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

    private function seedFavourites(): void
    {
        foreach ($this->favourites as $p) {
            if ($id = $this->med($p)) {
                DB::table('medicaments')->where('ID_Medicament', $id)->update(['is_favorite' => true]);
            }
        }
    }

    private function seedHistory(): void
    {
        $today = Carbon::today();
        $chronic = [
            null, null, null, 'Hypertension artérielle', 'Diabète type 2', 'Asthme',
            'Hypothyroïdie', 'Hypertension artérielle, Diabète type 2', 'Dyslipidémie',
        ];
        $allergies = [null, null, null, null, 'Pénicilline', 'Aspirine', 'Pollen', 'Arachides', 'Iode'];
        $notes = [
            'Patient ponctuel, suivi régulier.',
            'Préfère les rendez-vous en matinée.',
            'Antécédent de chirurgie (appendicectomie, 2015).',
            'Tabagisme sevré depuis 2022.',
            'Activité physique régulière conseillée.',
        ];

        for ($p = 0; $p < 45; $p++) {
            $gender = $p % 2 ? 'Male' : 'Female';
            $first = $gender === 'Male' ? $this->pick($this->maleFirstNames) : $this->pick($this->femaleFirstNames);
            $last = $this->pick($this->lastNames);
            $birth = Carbon::now()->subYears(rand(3, 80))->subDays(rand(0, 364));
            $minor = $birth->diffInYears(now()) < 18;
            $mutuelle = $this->pick([null, 'CNSS', 'CNOPS', 'CNSS', 'AXA Assurance', 'RMA Watanya']);

            $patient = Patient::create([
                'first_name'         => $first,
                'last_name'          => $last,
                'birth_day'          => $birth->toDateString(),
                'gender'             => $gender,
                'CIN'                => $minor ? null : $this->cin(),
                'guardian_cin'       => $minor ? $this->cin() : null,
                'guardian_relation'  => $minor ? ($this->pick(['father', 'mother'])) : null,
                'phone_num'          => $this->pick(['06', '07']) . rand(10000000, 99999999),
                'email'              => $minor ? null : strtolower(str_replace(' ', '', $first . '.' . $last)) . rand(1, 99) . '@gmail.com',
                'mutuelle'           => $mutuelle,
                'allergies'          => $this->pick($allergies),
                'chronic_conditions' => $minor ? null : $this->pick($chronic),
                'blood_type'         => $this->pick(['A+', 'A+', 'O+', 'O+', 'B+', 'AB+', 'O-', 'A-']),
                'DDR'                => ($gender === 'Female' && !$minor && rand(0, 3) === 0) ? $today->copy()->subDays(rand(10, 60))->toDateString() : null,
                'notes'              => '[SIMULATION]',
                'archived'           => $p >= 42, // a few archived patients for the archive tab
                'created_at'         => $today->copy()->subDays(rand(150, 200)),
            ]);

            // 1-6 past visits over the last ~6 months, then sometimes an upcoming one
            $visits = rand(1, 6);
            $dates = [];
            for ($v = 0; $v < $visits; $v++) {
                $d = $today->copy()->subDays(rand(1, 180));
                if ($d->isSunday()) $d->subDay();
                $dates[] = $d;
            }
            usort($dates, fn ($a, $b) => $a <=> $b);

            foreach ($dates as $i => $d) {
                $this->pastVisit($patient, $d, $i === 0 ? 'Consultation' : $this->pick(['Consultation', 'Control']));
            }

            if (rand(0, 2) === 0) {
                $d = $today->copy()->addDays(rand(1, 20));
                if ($d->isSunday()) $d->addDay();
                $this->appt($patient, $d, $this->pick(['Consultation', 'Control']), 'Programmé', $d->copy()->setTime(rand(8, 17), $this->pick([0, 15, 30, 45])));
            }

            // medical certificates for some adults
            if (!$minor && rand(0, 3) === 0) {
                $start = $today->copy()->subDays(rand(5, 90));
                $days = $this->pick([2, 3, 5, 7, 15]);
                DB::table('certificats_medicaux')->insert([
                    'ID_patient' => $patient->ID_patient,
                    'start_date' => $start->toDateString(),
                    'end_date'   => $start->copy()->addDays($days - 1)->toDateString(),
                    'content'    => "Je soussigné, Docteur en médecine, certifie avoir examiné ce jour "
                        . ($gender === 'Male' ? 'M.' : 'Mme') . " {$first} {$last} et déclare que son état de santé "
                        . "nécessite un repos de {$days} jours à compter du " . $start->format('d/m/Y') . ", sauf complications.",
                    'created_at' => $start, 'updated_at' => $start,
                ]);
            }
        }
    }

    private function pastVisit(Patient $patient, Carbon $date, string $type): void
    {
        $cancelled = rand(0, 12) === 0;
        $diag = array_rand($this->cases);
        [$text, $meds, $analyses, $acts] = $this->cases[$diag];
        $start = $date->copy()->setTime(rand(8, 17), $this->pick([0, 10, 20, 30, 40, 50]));

        $appt = $this->appt($patient, $date, $type, $cancelled ? 'Annulé' : 'Terminé', $start);
        if ($cancelled) return;

        $fee = $type === 'Control' ? 0 : 250;
        $actRows = [];
        foreach ($acts as $a) {
            $price = ['ECG' => 150, 'Glycémie capillaire' => 30, 'Injection' => 50, 'Pansement' => 80, 'Nébulisation' => 100][$a];
            $actRows[] = ['name' => $a, 'price' => $price];
            $fee += $price;
        }
        $credit = ($fee > 0 && rand(0, 7) === 0) ? $this->pick([50, 100, 150]) : 0;

        $appt->forceFill([
            'diagnostic'              => $diag,
            'medical_acts'            => $actRows ?: null,
            'total_fee'               => $fee,
            'payement'                => max(0, $fee - $credit),
            'credit'                  => $credit,
            'consultation_started_at' => $start->copy()->addMinutes(rand(5, 40)),
        ])->save();
        $appt->consultation_ended_at = $appt->consultation_started_at->copy()->addMinutes(rand(8, 28));
        $appt->save();

        CaseDescription::create([
            'case_description' => $text,
            'weight'           => $this->randFloat(48, 98),
            'tall'             => rand(152, 188),
            'pulse'            => rand(60, 98),
            'temperature'      => str_contains($text, 'Fièvre') || str_contains($text, 'fièvre') ? $this->randFloat(38.2, 39.2) : $this->randFloat(36.4, 37.3),
            'blood_pressure'   => (str_contains($diag, 'Hypertension') ? rand(140, 162) : rand(105, 135)) . '/' . rand(65, 92),
            'spo2'             => rand(95, 100),
            'ID_RV'            => $appt->ID_RV,
            'created_at'       => $start, 'updated_at' => $start,
        ]);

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

    private function appt(Patient $patient, Carbon $date, string $type, string $status, Carbon $start): Appointment
    {
        $appt = Appointment::create([
            'appointment_date' => $date->toDateString(),
            'type'             => $type,
            'status'           => $status,
            'mutuelle'         => (bool) $patient->mutuelle,
            'payement'         => 0,
            'total_fee'        => $type === 'Control' ? 0 : 250,
            'ID_patient'       => $patient->ID_patient,
        ]);
        $appt->start_time = $start->toDateTimeString();
        $appt->created_at = $start->copy()->subDays(rand(1, 10));
        $appt->save();
        return $appt;
    }

    private function cin(): string
    {
        return $this->pick(['F', 'FA', 'FB', 'FC', 'BK', 'BE', 'AB', 'BH']) . rand(100000, 999999);
    }

    /** Older simulation patients (TodayBoardSeeder) only have name/phone — give them a fuller file. */
    private function enrichExistingPatients(): void
    {
        Patient::whereIn('ID_patient', $this->simulationPatientIds())
            ->whereNull('blood_type')->get()->each(function (Patient $p) {
            $p->update([
                'blood_type'         => $this->pick(['A+', 'O+', 'O+', 'B+', 'AB+']),
                'allergies'          => $this->pick([null, null, null, 'Pénicilline', 'Pollen']),
                'chronic_conditions' => $this->pick([null, null, 'Hypertension artérielle', 'Diabète type 2', 'Asthme']),
            ]);
        });
    }

    private function seedStock(): void
    {
        if (DB::table('stock_items')->count() > 0) return;
        $today = Carbon::today();
        $items = [
            ['Gants d\'examen nitrile (M)', 14, 10, 'boîte', 'Sothema Médical', 65.00, 540],
            ['Seringues 5 mL', 320, 100, 'unité', 'Pharma 5 Distribution', 1.20, 700],
            ['Compresses stériles 10x10', 45, 30, 'paquet', 'Sothema Médical', 18.50, 900],
            ['Alcool 70°', 6, 5, 'flacon 1 L', 'Cooper Pharma', 32.00, 400],
            ['Bétadine dermique 10%', 3, 5, 'flacon', 'Cooper Pharma', 41.00, 220],
            ['Bandelettes glycémie', 2, 4, 'boîte de 50', 'Accu-Chek Maroc', 180.00, 45],
            ['Lancettes', 150, 50, 'unité', 'Accu-Chek Maroc', 0.80, 600],
            ['Électrodes ECG', 80, 100, 'unité', 'MedEquip Casablanca', 2.50, 365],
            ['Abaisse-langues', 200, 50, 'unité', 'Sothema Médical', 0.30, 1000],
            ['Sparadrap 5 cm', 12, 5, 'rouleau', 'Pharma 5 Distribution', 22.00, 800],
            ['Masques chirurgicaux', 4, 5, 'boîte de 50', 'Sothema Médical', 45.00, 500],
            ['Sérum physiologique 5 mL', 60, 40, 'unidose', 'Laprophan', 1.10, 25],
            ['Papier ECG thermique', 5, 3, 'rouleau', 'MedEquip Casablanca', 38.00, null],
            ['Kit de suture', 9, 5, 'kit', 'MedEquip Casablanca', 95.00, 300],
            ['Draps d\'examen', 7, 4, 'rouleau', 'Sothema Médical', 55.00, null],
        ];
        foreach ($items as [$name, $qty, $thr, $unit, $supplier, $price, $expDays]) {
            DB::table('stock_items')->insert([
                'name' => $name, 'quantity' => $qty, 'threshold' => $thr, 'unit' => $unit,
                'supplier' => $supplier, 'purchase_price' => $price,
                'expiration_date' => $expDays ? $today->copy()->addDays($expDays)->toDateString() : null,
                'archived' => false, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
    }

    private function seedLetters(): void
    {
        if (DB::table('custom_documents')->count() > 0) return;
        $docs = [
            ['Lettre d\'orientation — Cardiologie',
             '<p>Cher Confrère,</p><p>Je vous adresse M. Rachid Bennani, 58 ans, hypertendu connu sous Amlor 5 mg et Coversyl 5 mg, pour avis spécialisé devant des palpitations récidivantes depuis un mois.</p><p>L\'ECG réalisé au cabinet montre un rythme sinusal avec des extrasystoles auriculaires isolées. TA : 152/88 mmHg.</p><p>Je vous remercie de bien vouloir le prendre en charge et reste à votre disposition.</p><p>Confraternellement.</p>'],
            ['Compte rendu de consultation',
             '<h2>Compte rendu</h2><p><strong>Motif :</strong> douleurs épigastriques post-prandiales.</p><p><strong>Examen :</strong> abdomen souple, sensibilité épigastrique, pas de défense.</p><p><strong>Conclusion :</strong> gastrite probable. Traitement par IPP pendant un mois, sérologie H. pylori demandée.</p>'],
            ['Certificat d\'aptitude sportive',
             '<p>Je soussigné, certifie avoir examiné ce jour l\'enfant Youssef Tazi, né le 12/03/2014, et n\'avoir constaté aucune contre-indication apparente à la pratique du football en compétition.</p><p>Certificat établi à la demande de l\'intéressé et remis en main propre pour servir et valoir ce que de droit.</p>'],
            ['Lettre d\'orientation — Radiologie',
             '<p>Cher Confrère,</p><p>Merci de bien vouloir réaliser une échographie abdominale chez Mme Khadija Alaoui, 44 ans, pour douleurs de l\'hypocondre droit évoluant depuis trois semaines.</p><p>Bien confraternellement.</p>'],
        ];
        foreach ($docs as $i => [$title, $content]) {
            $t = now()->subDays(30 - $i * 7);
            DB::table('custom_documents')->insert(['title' => $title, 'content' => $content, 'created_at' => $t, 'updated_at' => $t]);
        }
    }

    private function seedMessages(): void
    {
        $doctor = DB::table('users')->where('role', 'admin')->value('id');
        $nurse = DB::table('users')->where('role', 'nurse')->value('id');
        if (!$doctor || !$nurse || DB::table('messages')->count() > 2) return;
        $base = now()->subHours(3);
        $thread = [
            [$nurse, $doctor, 'Bonjour Docteur, la salle d\'attente est pleine ce matin, 9 patients enregistrés.'],
            [$doctor, $nurse, 'Merci. Faites passer en priorité la patiente fébrile arrivée à 8h40.'],
            [$nurse, $doctor, 'C\'est fait, elle est en préparation. Température 38,9 °C, SpO2 97 %.'],
            [$doctor, $nurse, 'Parfait, je la vois juste après ce patient.'],
            [$nurse, $doctor, 'Le stock de bandelettes glycémie est presque épuisé (2 boîtes).'],
            [$doctor, $nurse, 'Passez commande chez le fournisseur habituel aujourd\'hui s\'il vous plaît.'],
            [$nurse, $doctor, 'Commande passée, livraison prévue demain matin.'],
        ];
        foreach ($thread as $i => [$from, $to, $body]) {
            $t = $base->copy()->addMinutes($i * 14);
            DB::table('messages')->insert([
                'sender_id' => $from, 'receiver_id' => $to, 'body' => $body,
                'read_at' => $i < 6 ? $t->copy()->addMinutes(2) : null,
                'created_at' => $t, 'updated_at' => $t,
            ]);
        }
    }

    private function seedNotifications(): void
    {
        $rows = [
            ['credit', 'warning', 'Crédit patient', 'Mme Salma Idrissi a un reste à payer de 100 DH.', 5],
            ['appointment', 'info', 'Nouveau rendez-vous', 'Rendez-vous ajouté pour M. Omar Lahlou demain à 10h30.', 30],
            ['backup', 'success', 'Sauvegarde terminée', 'La sauvegarde quotidienne de la base a été effectuée.', 600],
            ['appointment', 'warning', 'Rendez-vous annulé', 'M. Karim Fassi a annulé son rendez-vous de 15h00.', 90],
        ];
        foreach ($rows as [$type, $level, $title, $message, $minsAgo]) {
            $t = now()->subMinutes($minsAgo);
            DB::table('app_notifications')->insert([
                'type' => $type, 'level' => $level, 'title' => $title, 'message' => $message,
                'read_at' => $minsAgo > 300 ? $t : null, 'created_at' => $t, 'updated_at' => $t,
            ]);
        }
    }

    private function seedClosedDays(): void
    {
        $doctor = DB::table('users')->where('role', 'admin')->value('id');
        foreach ([['2026-11-06', 'Fête de la Marche Verte'], ['2026-11-18', 'Fête de l\'Indépendance'], ['2026-11-12', 'Congrès médical']] as [$d, $reason]) {
            DB::table('closed_days')->updateOrInsert(['date' => $d], [
                'reason' => $reason, 'created_by' => $doctor, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
    }
}

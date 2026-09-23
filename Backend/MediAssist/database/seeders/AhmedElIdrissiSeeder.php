<?php

namespace Database\Seeders;

use App\Models\Analysis;
use App\Models\Appointment;
use App\Models\CaseDescription;
use App\Models\CompteRendu;
use App\Models\Medicament;
use App\Models\Patient;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

/**
 * Fictional, realistic test patient ("Ahmed El Idrissi") used to
 * exercise the AI patient-summary microservice end-to-end. Idempotent:
 * removes any prior copy (matched by CIN) and its dependent rows before
 * recreating, so `db:seed --class=AhmedElIdrissiSeeder` is safe to re-run.
 */
class AhmedElIdrissiSeeder extends Seeder
{
    private const CIN = 'BE458796';

    public function run(): void
    {
        $this->cleanup();

        $patient = Patient::create([
            'first_name'         => 'Ahmed',
            'last_name'          => 'El Idrissi',
            'gender'             => 'Male',
            'birth_day'          => '1972-03-14',
            'blood_type'         => 'A+',
            'CIN'                => self::CIN,
            'phone_num'          => '+212661234567',
            'email'              => 'ahmed.elidrissi@example.com',
            'mutuelle'           => 'CNSS',
            'allergies'          => 'Pénicilline',
            'chronic_conditions' => 'Hypertension artérielle, Diabète type 2',
            'notes'              => 'Ancien fumeur (20 paquets/année), arrêt depuis 2019.',
            'archived'           => false,
        ]);

        foreach ($this->consultations() as $c) {
            $rv = Appointment::create([
                'ID_patient'       => $patient->ID_patient,
                'appointment_date' => $c['date'],
                'type'             => 'Consultation',
                'status'           => 'Terminé',
                'diagnostic'       => $c['diagnostic'],
            ]);

            CaseDescription::create(array_merge(
                ['ID_RV' => $rv->ID_RV, 'case_description' => $c['case']],
                $c['vitals']
            ));

            CompteRendu::create([
                'ID_RV'       => $rv->ID_RV,
                'type'        => 'Compte rendu',
                'description' => $c['report'],
            ]);

            foreach ($c['meds'] as [$name, $dosage, $freq]) {
                $rv->medicaments()->attach(
                    Medicament::firstOrCreate(['name' => $name])->ID_Medicament,
                    ['dosage' => $dosage, 'frequence' => $freq, 'duree' => null]
                );
            }
            foreach ($c['analyses'] as $name) {
                $rv->analyses()->attach(Analysis::firstOrCreate(['type_analyse' => $name])->ID_Analyse);
            }
        }

        $this->command?->info("Ahmed El Idrissi seeded: ID_patient={$patient->ID_patient}, ".
            Appointment::where('ID_patient', $patient->ID_patient)->count().' consultations.');
    }

    private function cleanup(): void
    {
        foreach (Patient::where('CIN', self::CIN)->get() as $p) {
            $rvIds = Appointment::where('ID_patient', $p->ID_patient)->pluck('ID_RV');
            if ($rvIds->isNotEmpty()) {
                CaseDescription::whereIn('ID_RV', $rvIds)->delete();
                CompteRendu::whereIn('ID_RV', $rvIds)->delete();
                DB::table('appointment_medicament')->whereIn('ID_RV', $rvIds)->delete();
                DB::table('appointment_analyse')->whereIn('ID_RV', $rvIds)->delete();
                Appointment::whereIn('ID_RV', $rvIds)->delete();
            }
            Patient::where('ID_patient', $p->ID_patient)->delete();
        }
    }

    private function consultations(): array
    {
        return [
            [
                'date' => '2024-01-15', 'diagnostic' => 'Hypertension artérielle mal contrôlée',
                'case' => 'Symptômes : céphalées, vertiges, fatigue. Patient hypertendu connu. Mauvaise observance du traitement. Pression artérielle élevée. Pas de douleur thoracique.',
                'vitals' => ['weight' => 92, 'tall' => 176, 'temperature' => 36.8, 'blood_pressure' => '165/100', 'pulse' => 92, 'spo2' => 98],
                'meds' => [['Amlodipine 5 mg', '5 mg', '1 comprimé/jour'], ['Metformine 850 mg', '850 mg', '1 comprimé matin et soir']],
                'analyses' => ['NFS', 'Glycémie à jeun', 'HbA1c', 'Créatinine', 'Ionogramme'],
                'report' => 'Conseils hygiéno-diététiques. Réduction du sel. Contrôle dans un mois.',
            ],
            [
                'date' => '2024-02-22', 'diagnostic' => 'Diabète insuffisamment équilibré',
                'case' => 'Symptômes : fatigue persistante, soif importante, polyurie.',
                'vitals' => ['weight' => 91, 'temperature' => 36.7, 'blood_pressure' => '150/95', 'pulse' => 88, 'spo2' => 99],
                'meds' => [['Metformine 1000 mg', '1000 mg', '2 fois/jour'], ['Amlodipine 10 mg', '10 mg', '1 fois/jour']],
                'analyses' => [],
                'report' => 'Résultats biologiques : Glycémie 2.12 g/L, HbA1c 8.6 % (déséquilibre glycémique), Créatinine normale, NFS normale. Adaptation thérapeutique. Conseils alimentaires. Programme d\'activité physique.',
            ],
            [
                'date' => '2024-05-18', 'diagnostic' => 'Risque cardiovasculaire élevé',
                'case' => 'Symptôme : douleur thoracique légère à l\'effort.',
                'vitals' => ['weight' => 89, 'temperature' => 36.9, 'blood_pressure' => '145/90', 'pulse' => 85],
                'meds' => [['Atorvastatine 20 mg', '20 mg', 'Le soir'], ['Aspirine 100 mg', '100 mg', '1/jour']],
                'analyses' => ['ECG', 'Troponine', 'Bilan lipidique'],
                'report' => 'Examens : ECG normal, troponine négative, hypercholestérolémie. Pas de syndrome coronarien aigu. Surveillance cardiologique recommandée.',
            ],
            [
                'date' => '2024-09-12', 'diagnostic' => 'Bronchite aiguë',
                'case' => 'Symptômes : toux, fièvre, courbatures.',
                'vitals' => ['temperature' => 38.7, 'blood_pressure' => '138/86', 'pulse' => 97, 'spo2' => 96],
                'meds' => [['Paracétamol', '1 g', 'Toutes les 8 h'], ['Azithromycine', '', 'Selon protocole']],
                'analyses' => ['CRP', 'Radiographie thoracique'],
                'report' => 'Traitement symptomatique. Hydratation. Repos.',
            ],
            [
                'date' => '2025-01-08', 'diagnostic' => 'Hypertension contrôlée. Diabète équilibré. Bonne observance thérapeutique.',
                'case' => 'Suivi annuel.',
                'vitals' => ['weight' => 86, 'tall' => 176, 'temperature' => 36.6, 'blood_pressure' => '128/80', 'pulse' => 74, 'spo2' => 99],
                'meds' => [['Metformine 1000 mg', '1000 mg', '2 fois/jour'], ['Amlodipine 10 mg', '10 mg', '1 fois/jour'], ['Atorvastatine 20 mg', '20 mg', 'Le soir'], ['Aspirine 100 mg', '100 mg', '1/jour']],
                'analyses' => ['HbA1c', 'Glycémie à jeun', 'Cholestérol LDL', 'Créatinine'],
                'report' => 'Résultats : HbA1c 6.8 %, Glycémie 1.28 g/L, Cholestérol LDL normal, Créatinine normale. Évolution très favorable. Poursuite du traitement. Suivi dans six mois.',
            ],
        ];
    }
}

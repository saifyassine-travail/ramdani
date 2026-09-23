<?php

namespace Database\Seeders;

use App\Models\Analysis;
use App\Models\Appointment;
use App\Models\CaseDescription;
use App\Models\Certificate;
use App\Models\CompteRendu;
use App\Models\Medicament;
use App\Models\Patient;
use App\Models\PatientDocument;
use Illuminate\Database\Seeder;

class PatientSummaryTestDataSeeder extends Seeder
{
    /**
     * Seed a realistic patient record (Ahmed El Idrissi) for end-to-end
     * testing of the AI patient-summary microservice.
     */
    public function run(): void
    {
        $patient = Patient::create([
            'first_name' => 'Ahmed',
            'last_name' => 'El Idrissi',
            'birth_day' => '1972-03-14',
            'gender' => 'Male',
            'CIN' => 'BE458796',
            'phone_num' => '+212661234567',
            'email' => 'ahmed.elidrissi@example.com',
            'mutuelle' => 'CNSS',
            'allergies' => 'Pénicilline',
            'chronic_conditions' => 'Hypertension artérielle, Diabète type 2',
            'notes' => "Ancien fumeur (20 paquets/année), arrêt depuis 2019",
            'archived' => false,
            'blood_type' => 'A+',
        ]);

        $analysisCache = [];
        $getAnalysis = function (string $type, ?string $departement = null) use (&$analysisCache) {
            if (!isset($analysisCache[$type])) {
                $analysisCache[$type] = Analysis::firstOrCreate(
                    ['type_analyse' => $type],
                    ['departement' => $departement, 'archived' => false]
                );
            }
            return $analysisCache[$type];
        };

        $medicamentCache = [];
        $getMedicament = function (string $name, ?string $dosage = null) use (&$medicamentCache) {
            $key = $name . '|' . $dosage;
            if (!isset($medicamentCache[$key])) {
                $medicamentCache[$key] = Medicament::firstOrCreate(
                    ['name' => $name, 'dosage' => $dosage],
                    ['price' => 0]
                );
            }
            return $medicamentCache[$key];
        };

        // --- Consultation 1 : 15/01/2024 ---
        $appt1 = Appointment::create([
            'appointment_date' => '2024-01-15',
            'type' => 'Consultation',
            'status' => 'Terminé',
            'diagnostic' => 'Hypertension artérielle mal contrôlée.',
            'mutuelle' => true,
            'payement' => 300,
            'ID_patient' => $patient->ID_patient,
        ]);

        CaseDescription::create([
            'ID_RV' => $appt1->ID_RV,
            'case_description' => "Symptômes: Céphalées, vertiges, fatigue.\nPatient hypertendu connu, mauvaise observance du traitement, pression artérielle élevée, pas de douleur thoracique.",
            'weight' => 92,
            'tall' => 176,
            'temperature' => 36.8,
            'blood_pressure' => '165/100',
            'pulse' => 92,
            'spo2' => 98,
        ]);

        $appt1->analyses()->attach([
            $getAnalysis('NFS', 'Analyse')->ID_Analyse,
            $getAnalysis('Glycémie à jeun', 'Analyse')->ID_Analyse,
            $getAnalysis('HbA1c', 'Analyse')->ID_Analyse,
            $getAnalysis('Créatinine', 'Analyse')->ID_Analyse,
            $getAnalysis('Ionogramme', 'Analyse')->ID_Analyse,
        ]);

        $appt1->medicaments()->attach([
            $getMedicament('Amlodipine', '5 mg')->ID_Medicament => ['dosage' => '5 mg', 'frequence' => '1 comprimé/jour', 'duree' => null],
            $getMedicament('Metformine', '850 mg')->ID_Medicament => ['dosage' => '850 mg', 'frequence' => '1 comprimé matin et soir', 'duree' => null],
        ]);

        CompteRendu::create([
            'ID_RV' => $appt1->ID_RV,
            'type' => 'Compte rendu',
            'description' => "Conseils hygiéno-diététiques. Réduction du sel. Contrôle dans un mois.",
        ]);

        // --- Consultation 2 : 22/02/2024 ---
        $appt2 = Appointment::create([
            'appointment_date' => '2024-02-22',
            'type' => 'Control',
            'status' => 'Terminé',
            'diagnostic' => 'Diabète insuffisamment équilibré.',
            'mutuelle' => true,
            'payement' => 300,
            'ID_patient' => $patient->ID_patient,
        ]);

        CaseDescription::create([
            'ID_RV' => $appt2->ID_RV,
            'case_description' => "Symptômes: Fatigue persistante, soif importante, polyurie.",
            'weight' => 91,
            'temperature' => 36.7,
            'blood_pressure' => '150/95',
            'pulse' => 88,
            'spo2' => 99,
            'notes' => "Glycémie: 2.12 g/L, HbA1c: 8.6%, Créatinine: Normale, NFS: Normale.",
        ]);

        $appt2->medicaments()->attach([
            $getMedicament('Metformine', '1000 mg')->ID_Medicament => ['dosage' => '1000 mg', 'frequence' => '2 fois/jour', 'duree' => null],
            $getMedicament('Amlodipine', '10 mg')->ID_Medicament => ['dosage' => '10 mg', 'frequence' => '1 fois/jour', 'duree' => null],
        ]);

        CompteRendu::create([
            'ID_RV' => $appt2->ID_RV,
            'type' => 'Compte rendu',
            'description' => "Adaptation thérapeutique. Conseils alimentaires. Programme d'activité physique.",
        ]);

        // --- Consultation 3 : 18/05/2024 ---
        $appt3 = Appointment::create([
            'appointment_date' => '2024-05-18',
            'type' => 'Consultation',
            'status' => 'Terminé',
            'diagnostic' => 'Risque cardiovasculaire élevé.',
            'mutuelle' => true,
            'payement' => 300,
            'ID_patient' => $patient->ID_patient,
        ]);

        CaseDescription::create([
            'ID_RV' => $appt3->ID_RV,
            'case_description' => "Symptômes: Douleur thoracique légère à l'effort.",
            'weight' => 89,
            'temperature' => 36.9,
            'blood_pressure' => '145/90',
            'pulse' => 85,
            'notes' => "ECG normal. Troponine négative. Hypercholestérolémie.",
        ]);

        $appt3->analyses()->attach([
            $getAnalysis('ECG', 'Radio')->ID_Analyse,
            $getAnalysis('Troponine', 'Analyse')->ID_Analyse,
            $getAnalysis('Bilan lipidique', 'Analyse')->ID_Analyse,
        ]);

        $appt3->medicaments()->attach([
            $getMedicament('Atorvastatine', '20 mg')->ID_Medicament => ['dosage' => '20 mg', 'frequence' => 'Le soir', 'duree' => null],
            $getMedicament('Aspirine', '100 mg')->ID_Medicament => ['dosage' => '100 mg', 'frequence' => '1/jour', 'duree' => null],
        ]);

        CompteRendu::create([
            'ID_RV' => $appt3->ID_RV,
            'type' => 'Compte rendu',
            'description' => "Pas de syndrome coronarien aigu. Surveillance cardiologique recommandée.",
        ]);

        // --- Consultation 4 : 12/09/2024 ---
        $appt4 = Appointment::create([
            'appointment_date' => '2024-09-12',
            'type' => 'Consultation',
            'status' => 'Terminé',
            'diagnostic' => 'Bronchite aiguë.',
            'mutuelle' => true,
            'payement' => 300,
            'ID_patient' => $patient->ID_patient,
        ]);

        CaseDescription::create([
            'ID_RV' => $appt4->ID_RV,
            'case_description' => "Symptômes: Toux, fièvre, courbatures.",
            'temperature' => 38.7,
            'blood_pressure' => '138/86',
            'pulse' => 97,
            'spo2' => 96,
        ]);

        $appt4->analyses()->attach([
            $getAnalysis('CRP', 'Analyse')->ID_Analyse,
            $getAnalysis('Radiographie thoracique', 'Radio')->ID_Analyse,
        ]);

        $appt4->medicaments()->attach([
            $getMedicament('Paracétamol')->ID_Medicament => ['dosage' => '1 g', 'frequence' => 'toutes les 8 h', 'duree' => null],
            $getMedicament('Azithromycine')->ID_Medicament => ['dosage' => null, 'frequence' => 'Selon protocole', 'duree' => null],
        ]);

        CompteRendu::create([
            'ID_RV' => $appt4->ID_RV,
            'type' => 'Compte rendu',
            'description' => "Traitement symptomatique. Hydratation. Repos.",
        ]);

        Certificate::create([
            'start_date' => '2024-09-12',
            'end_date' => '2024-09-16',
            'ID_patient' => $patient->ID_patient,
        ]);

        // --- Consultation 5 : 08/01/2025 (suivi annuel) ---
        $appt5 = Appointment::create([
            'appointment_date' => '2025-01-08',
            'type' => 'Control',
            'status' => 'Terminé',
            'diagnostic' => "Hypertension contrôlée. Diabète équilibré. Bonne observance thérapeutique.",
            'mutuelle' => true,
            'payement' => 300,
            'ID_patient' => $patient->ID_patient,
        ]);

        CaseDescription::create([
            'ID_RV' => $appt5->ID_RV,
            'case_description' => "Suivi annuel.",
            'weight' => 86,
            'tall' => 176,
            'temperature' => 36.6,
            'blood_pressure' => '128/80',
            'pulse' => 74,
            'spo2' => 99,
            'notes' => "IMC: 27.8. HbA1c: 6.8%, Glycémie: 1.28 g/L, Cholestérol LDL: Normal, Créatinine: Normale.",
        ]);

        $appt5->medicaments()->attach([
            $getMedicament('Metformine', '1000 mg')->ID_Medicament => ['dosage' => null, 'frequence' => null, 'duree' => null],
            $getMedicament('Amlodipine', '10 mg')->ID_Medicament => ['dosage' => null, 'frequence' => null, 'duree' => null],
            $getMedicament('Atorvastatine', '20 mg')->ID_Medicament => ['dosage' => null, 'frequence' => null, 'duree' => null],
            $getMedicament('Aspirine', '100 mg')->ID_Medicament => ['dosage' => null, 'frequence' => null, 'duree' => null],
        ]);

        CompteRendu::create([
            'ID_RV' => $appt5->ID_RV,
            'type' => 'Compte rendu',
            'description' => "Évolution très favorable. Poursuite du traitement. Suivi dans six mois.",
        ]);

        // --- Documents patient (métadonnées uniquement, pas de fichiers réels) ---
        $documents = [
            ['name' => 'ECG_2024.pdf', 'type' => 'ECG', 'date' => '2024-05-18'],
            ['name' => 'RadioThorax_2024.pdf', 'type' => 'Imagerie', 'date' => '2024-09-12'],
            ['name' => 'HbA1c_2024.pdf', 'type' => 'Biologie', 'date' => '2024-02-22'],
            ['name' => 'HbA1c_2025.pdf', 'type' => 'Biologie', 'date' => '2025-01-08'],
            ['name' => 'Bilan_Lipidique.pdf', 'type' => 'Biologie', 'date' => '2024-05-18'],
        ];

        foreach ($documents as $doc) {
            PatientDocument::create([
                'ID_patient' => $patient->ID_patient,
                'document_name' => $doc['name'],
                'document_type' => $doc['type'],
                'file_path' => 'test-data/' . $doc['name'],
                'file_size' => 102400,
                'uploaded_at' => $doc['date'],
            ]);
        }

        $this->command?->info("Patient de test créé : {$patient->first_name} {$patient->last_name} (ID_patient={$patient->ID_patient})");
    }
}

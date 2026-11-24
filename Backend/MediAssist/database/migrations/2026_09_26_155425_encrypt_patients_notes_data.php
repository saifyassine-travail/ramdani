<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

/**
 * OWASP A02 : patients.notes passe au cast Laravel `encrypted`. La colonne
 * est déjà `text` — aucun changement de schéma, uniquement le chiffrement
 * des valeurs déjà stockées en clair (sans ça, le nouveau cast lèverait une
 * DecryptException à la lecture de ces lignes existantes).
 *
 * Ce champ n'est chiffrable que parce qu'il vient d'être retiré de la
 * recherche ILIKE (PatientController::search). CIN, guardian_cin et
 * phone_num restent en clair : la recherche par sous-chaîne dessus est
 * conservée (décision produit, voir docs/SECURITE-A07-MFA-TOTP.md).
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('patients')
            ->whereNotNull('notes')
            ->where('notes', '!=', '')
            ->orderBy('ID_patient')
            ->chunkById(100, function ($rows) {
                foreach ($rows as $row) {
                    DB::table('patients')->where('ID_patient', $row->ID_patient)->update([
                        'notes' => Crypt::encryptString($row->notes),
                    ]);
                }
            }, column: 'ID_patient');
    }

    public function down(): void
    {
        DB::table('patients')
            ->whereNotNull('notes')
            ->where('notes', '!=', '')
            ->orderBy('ID_patient')
            ->chunkById(100, function ($rows) {
                foreach ($rows as $row) {
                    try {
                        $plain = Crypt::decryptString($row->notes);
                    } catch (\Throwable $e) {
                        continue;
                    }
                    DB::table('patients')->where('ID_patient', $row->ID_patient)->update([
                        'notes' => $plain,
                    ]);
                }
            }, column: 'ID_patient');
    }
};

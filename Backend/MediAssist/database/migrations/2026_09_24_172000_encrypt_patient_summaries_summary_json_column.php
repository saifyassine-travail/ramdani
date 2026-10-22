<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * OWASP C2 : le résumé IA généré (patient_summaries.summary_json) contient
 * des données cliniques réelles, non anonymisées — c'est la donnée la plus
 * sensible du projet stockée en clair. Le modèle passe au cast Laravel
 * `encrypted:array` ; la colonne doit d'abord devenir `text` car un
 * `json` Postgres valide la syntaxe JSON à l'écriture et rejetterait la
 * sortie chiffrée (une chaîne opaque, pas du JSON).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('patient_summaries', function (Blueprint $table) {
            $table->text('summary_json')->nullable()->change();
        });

        // Chiffre les résumés déjà stockés en clair — sans ça, le nouveau
        // cast `encrypted:array` lèverait une DecryptException à la lecture
        // de ces lignes existantes.
        DB::table('patient_summaries')
            ->whereNotNull('summary_json')
            ->orderBy('id')
            ->chunkById(100, function ($rows) {
                foreach ($rows as $row) {
                    DB::table('patient_summaries')->where('id', $row->id)->update([
                        'summary_json' => Crypt::encryptString($row->summary_json),
                    ]);
                }
            });
    }

    public function down(): void
    {
        DB::table('patient_summaries')
            ->whereNotNull('summary_json')
            ->orderBy('id')
            ->chunkById(100, function ($rows) {
                foreach ($rows as $row) {
                    try {
                        $plain = Crypt::decryptString($row->summary_json);
                    } catch (\Throwable $e) {
                        continue;
                    }
                    DB::table('patient_summaries')->where('id', $row->id)->update([
                        'summary_json' => $plain,
                    ]);
                }
            });

        Schema::table('patient_summaries', function (Blueprint $table) {
            $table->json('summary_json')->nullable()->change();
        });
    }
};

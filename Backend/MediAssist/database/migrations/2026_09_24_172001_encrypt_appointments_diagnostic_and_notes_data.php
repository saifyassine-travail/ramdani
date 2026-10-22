<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

/**
 * OWASP C2 : appointments.diagnostic/notes passent au cast Laravel
 * `encrypted`. Les deux colonnes sont déjà `text` — aucun changement de
 * schéma nécessaire ici, uniquement le chiffrement des valeurs déjà
 * stockées en clair (sans ça, le nouveau cast lèverait une
 * DecryptException à la lecture de ces lignes existantes).
 */
return new class extends Migration
{
    public function up(): void
    {
        foreach (['diagnostic', 'notes'] as $column) {
            DB::table('appointments')
                ->whereNotNull($column)
                ->where($column, '!=', '')
                ->orderBy('ID_RV')
                ->chunkById(100, function ($rows) use ($column) {
                    foreach ($rows as $row) {
                        DB::table('appointments')->where('ID_RV', $row->ID_RV)->update([
                            $column => Crypt::encryptString($row->$column),
                        ]);
                    }
                }, column: 'ID_RV');
        }
    }

    public function down(): void
    {
        foreach (['diagnostic', 'notes'] as $column) {
            DB::table('appointments')
                ->whereNotNull($column)
                ->where($column, '!=', '')
                ->orderBy('ID_RV')
                ->chunkById(100, function ($rows) use ($column) {
                    foreach ($rows as $row) {
                        try {
                            $plain = Crypt::decryptString($row->$column);
                        } catch (\Throwable $e) {
                            continue;
                        }
                        DB::table('appointments')->where('ID_RV', $row->ID_RV)->update([
                            $column => $plain,
                        ]);
                    }
                }, column: 'ID_RV');
        }
    }
};

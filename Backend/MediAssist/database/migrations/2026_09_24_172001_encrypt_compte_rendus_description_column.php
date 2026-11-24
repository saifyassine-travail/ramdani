<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * OWASP C2 : compte_rendus.description (texte clinique) passe au cast
 * Laravel `encrypted`. La colonne est actuellement `string` (VARCHAR 255) —
 * un texte chiffré (IV + HMAC + ciphertext, encodé) dépasse largement 255
 * caractères même pour un texte source court, d'où le passage en `text`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('compte_rendus', function (Blueprint $table) {
            $table->text('description')->change();
        });

        DB::table('compte_rendus')
            ->whereNotNull('description')
            ->orderBy('ID_CR')
            ->chunkById(100, function ($rows) {
                foreach ($rows as $row) {
                    DB::table('compte_rendus')->where('ID_CR', $row->ID_CR)->update([
                        'description' => Crypt::encryptString($row->description),
                    ]);
                }
            }, column: 'ID_CR');
    }

    public function down(): void
    {
        DB::table('compte_rendus')
            ->whereNotNull('description')
            ->orderBy('ID_CR')
            ->chunkById(100, function ($rows) {
                foreach ($rows as $row) {
                    try {
                        $plain = Crypt::decryptString($row->description);
                    } catch (\Throwable $e) {
                        continue;
                    }
                    DB::table('compte_rendus')->where('ID_CR', $row->ID_CR)->update([
                        'description' => $plain,
                    ]);
                }
            }, column: 'ID_CR');

        Schema::table('compte_rendus', function (Blueprint $table) {
            $table->string('description')->change();
        });
    }
};

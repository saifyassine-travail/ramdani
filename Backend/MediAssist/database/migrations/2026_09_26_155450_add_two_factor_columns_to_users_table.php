<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * OWASP A07 : support du second facteur TOTP.
 *
 * `text` et non `string` : les deux premières colonnes sont chiffrées au
 * repos par les casts du modèle User, et un texte chiffré (IV + HMAC +
 * ciphertext encodés) dépasse largement les 255 caractères d'un VARCHAR
 * par défaut, même pour un secret de 32 caractères.
 *
 * two_factor_confirmed_at est le SEUL indicateur qui fait foi : un secret
 * généré mais jamais confirmé ne doit pas bloquer la connexion (sinon un
 * enrôlement abandonné en plein milieu verrouillerait le compte).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->text('two_factor_secret')->nullable();
            $table->text('two_factor_recovery_codes')->nullable();
            $table->timestamp('two_factor_confirmed_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn([
                'two_factor_secret',
                'two_factor_recovery_codes',
                'two_factor_confirmed_at',
            ]);
        });
    }
};

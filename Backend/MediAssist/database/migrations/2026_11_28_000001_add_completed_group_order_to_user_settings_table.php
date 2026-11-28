<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Préférence d'affichage de la colonne « Terminé » du tableau de bord :
 * regroupement des cartes par type de rendez-vous.
 *
 *   'control_first'      → les contrôles d'abord, puis les consultations
 *   'consultation_first' → l'inverse
 *   'queue'              → aucun regroupement (ordre du numéro d'ordre)
 *
 * Par défaut les contrôles passent devant, conformément à la demande du
 * cabinet : ils se relisent plus vite que les consultations complètes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('user_settings', function (Blueprint $table) {
            $table->string('completed_group_order', 20)
                ->default('control_first')
                ->after('show_reimbursement');
        });
    }

    public function down(): void
    {
        Schema::table('user_settings', function (Blueprint $table) {
            $table->dropColumn('completed_group_order');
        });
    }
};

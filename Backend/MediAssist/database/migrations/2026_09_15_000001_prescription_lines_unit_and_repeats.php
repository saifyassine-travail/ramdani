<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Prescription lines (appointment_medicament): a dose unit, and room for the
 * same medicine twice in one ordonnance.
 *
 * 1. `unite` — the unit the doctor picks for a dose (cp, UI, ml…). It used to
 *    be derived from the medicine's form with no way to override it; NULL keeps
 *    that derived behaviour, so every existing line prints exactly as before.
 *
 * 2. The primary key was (ID_RV, ID_Medicament, ordonnance_no), so one
 *    ordonnance could not hold the same medicine twice — e.g. an insulin
 *    prescribed as two lines with different doses. The save endpoint coped by
 *    keying lines on (medicine, ordonnance) and silently dropping the earlier
 *    line on every save. A surrogate `id` replaces that key.
 *
 *    The composite key was also the only index that led with ID_RV, which is
 *    how every lookup and the save's delete find an appointment's lines, so it
 *    is replaced by explicit indexes rather than simply dropped.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('appointment_medicament', function (Blueprint $table) {
            $table->string('unite', 20)->nullable()->after('duree');
        });

        Schema::table('appointment_medicament', function (Blueprint $table) {
            $table->dropPrimary('appointment_medicament_pkey');
        });

        Schema::table('appointment_medicament', function (Blueprint $table) {
            // bigserial PRIMARY KEY: PostgreSQL numbers the existing rows itself.
            $table->bigIncrements('id');
            $table->index(['ID_RV', 'ordonnance_no'], 'appointment_medicament_rv_ord_index');
            $table->index('ID_Medicament', 'appointment_medicament_medicament_index');
        });
    }

    public function down(): void
    {
        // The composite key cannot come back while repeated lines exist; keep
        // the first of each (appointment, medicine, ordonnance) group.
        DB::statement('
            DELETE FROM appointment_medicament a
            USING appointment_medicament b
            WHERE a."ID_RV" = b."ID_RV"
              AND a."ID_Medicament" = b."ID_Medicament"
              AND a.ordonnance_no = b.ordonnance_no
              AND a.id > b.id
        ');

        Schema::table('appointment_medicament', function (Blueprint $table) {
            $table->dropIndex('appointment_medicament_rv_ord_index');
            $table->dropIndex('appointment_medicament_medicament_index');
            $table->dropPrimary('appointment_medicament_pkey');
            $table->dropColumn('id');
        });

        Schema::table('appointment_medicament', function (Blueprint $table) {
            $table->primary(['ID_RV', 'ID_Medicament', 'ordonnance_no']);
            $table->dropColumn('unite');
        });
    }
};

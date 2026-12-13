<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * One row, clinic-wide, for the WhatsApp reminder.
 *
 * These settings used to live in `user_settings`, which has one row per user
 * — there are three. The reminder service reads `ORDER BY id ASC LIMIT 1`, so
 * it was reading the first admin's row, not the doctor's: had she changed her
 * reminder hour, nothing would have happened and nothing would have said why.
 * The reminder is a property of the clinic, not of whoever last opened
 * Settings, so it gets a table with exactly one row and no ambiguity.
 *
 * `user_settings.whatsapp_reminder_hour` / `_minute` are deliberately left in
 * place: the running reminder container still reads them, so dropping them
 * would break sending between this migration and the service rebuild.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('whatsapp_reminder_settings', function (Blueprint $table) {
            $table->id();

            // Master switch. The scheduler also has an env-level kill switch
            // (WHATSAPP_REMINDER_DISABLE_SCHEDULER); this is the one the
            // doctor controls, and either being off means nothing is sent.
            $table->boolean('enabled')->default(false);

            // Clinic wall-clock time, in CLINIC_TIMEZONE, not UTC.
            $table->unsignedTinyInteger('send_hour')->default(11);
            $table->unsignedTinyInteger('send_minute')->default(0);

            // The advance reminder: 1 = the day before. 0 disables it, leaving
            // only the same-day one.
            $table->unsignedTinyInteger('days_before')->default(1);

            // The morning-of reminder, sent in the same batch. Both can be on;
            // they are deduplicated separately (sent_reminders.kind).
            $table->boolean('same_day_reminder')->default(true);

            // 'all', 'Consultation' or 'Control' — matching appointments.type,
            // whose only two values in this database are those two.
            $table->string('appointment_types', 32)->default('all');

            // The wording the doctor wants, with {{1}} = first name and
            // {{2}} = appointment date. It is NOT what gets sent on its own:
            // Meta only delivers pre-approved templates to someone who has not
            // messaged the clinic in the last 24 hours, so this is the text
            // submitted for approval, and `template_status` says where it got to.
            $table->text('message')->nullable();

            $table->string('template_name', 128)->default('rappel_rendez_vous');
            $table->string('template_lang', 8)->default('fr');

            // Mirrors Meta's own status so the UI can say whether sending is
            // actually live: draft | pending | approved | rejected | unknown.
            $table->string('template_status', 24)->default('unknown');
            $table->text('template_status_detail')->nullable();
            $table->timestamp('template_status_checked_at')->nullable();
            $table->timestamp('template_submitted_at')->nullable();

            $table->timestamps();
        });

        // Seed the single row from whatever the clinic is running today, so
        // this migration changes no behaviour on its own. `enabled` starts
        // false on purpose: reminders are currently stopped at the user's
        // request, and a migration must not restart them behind their back.
        $existing = DB::table('user_settings')
            ->whereNotNull('whatsapp_reminder_hour')
            ->orderBy('id')
            ->first();

        DB::table('whatsapp_reminder_settings')->insert([
            'enabled' => false,
            'send_hour' => $existing->whatsapp_reminder_hour ?? 11,
            'send_minute' => $existing->whatsapp_reminder_minute ?? 0,
            'days_before' => 1,
            'same_day_reminder' => true,
            'appointment_types' => 'all',
            'message' => null,
            'template_name' => 'rappel_rendez_vous',
            'template_lang' => 'fr',
            'template_status' => 'unknown',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    public function down(): void
    {
        Schema::dropIfExists('whatsapp_reminder_settings');
    }
};

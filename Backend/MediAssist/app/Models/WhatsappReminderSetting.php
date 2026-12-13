<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * The clinic's single WhatsApp-reminder configuration row.
 *
 * Deliberately not per-user: see the table's migration. The reminder service
 * reads this same row directly from Postgres, so any column added here has to
 * be added to reminders/services/source_db.py too, or the service silently
 * keeps using its default.
 */
class WhatsappReminderSetting extends Model
{
    protected $table = 'whatsapp_reminder_settings';

    protected $fillable = [
        'enabled',
        'send_hour',
        'send_minute',
        'days_before',
        'same_day_reminder',
        'appointment_types',
        'message',
        'template_name',
        'template_lang',
        'template_status',
        'template_status_detail',
        'template_status_checked_at',
        'template_submitted_at',
    ];

    protected $casts = [
        'enabled' => 'boolean',
        'same_day_reminder' => 'boolean',
        'send_hour' => 'integer',
        'send_minute' => 'integer',
        'days_before' => 'integer',
        'template_status_checked_at' => 'datetime',
        'template_submitted_at' => 'datetime',
    ];

    /** The only row there is, created if the table was somehow left empty. */
    public static function current(): self
    {
        return static::query()->orderBy('id')->firstOrCreate([], []);
    }
}

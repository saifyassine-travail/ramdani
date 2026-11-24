<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Nightly automated backup for all users with Google linked (runs at 2:00 AM)
Schedule::command('backup:user --all')->dailyAt('02:00')->withoutOverlapping();

// Sanctum marque les tokens expirés (SANCTUM_TOKEN_EXPIRATION) mais ne les
// supprime jamais de la table personal_access_tokens : sans ce nettoyage,
// elle accumule indéfiniment des identifiants périmés.
Schedule::command('sanctum:prune-expired --hours=24')->daily();

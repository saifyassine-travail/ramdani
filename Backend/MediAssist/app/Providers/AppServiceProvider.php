<?php

namespace App\Providers;

use App\Models\Analysis;
use App\Models\Appointment;
use App\Models\Medicament;
use App\Models\Patient;
use App\Models\User;
use App\Observers\ActivityObserver;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Audit trail: log create/update/delete of the core records.
        foreach ([Patient::class, Appointment::class, Medicament::class, Analysis::class, User::class] as $model) {
            $model::observe(ActivityObserver::class);
        }

        // Per-account brute-force guard on /login — keyed on email+IP so a
        // shared clinic IP doesn't get one attacker's lockout applied to
        // everyone else, but a single account can't be hammered either.
        RateLimiter::for('login', function (Request $request) {
            return Limit::perMinute(5)->by($request->input('email') . '|' . $request->ip());
        });
    }
}

<?php

namespace App\Providers;

use App\Models\Analysis;
use App\Models\Appointment;
use App\Models\Medicament;
use App\Models\Patient;
use App\Models\User;
use App\Observers\ActivityObserver;
use App\Services\ActivityLogger;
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
        // OWASP C9: a tripped limit is itself a security signal (repeated
        // brute-force attempts) — silently returning Laravel's default 429
        // would leave no trace, so it's logged via the response() callback.
        RateLimiter::for('login', function (Request $request) {
            return Limit::perMinute(5)
                ->by($request->input('email') . '|' . $request->ip())
                ->response(function (Request $request, array $headers) {
                    ActivityLogger::log(
                        'security.rate_limited',
                        'Limite de tentatives de connexion dépassée pour ' . $request->input('email', '?')
                    );
                    return response()->json(['message' => 'Too many login attempts.'], 429, $headers);
                });
        });

        // Patient AI summary endpoints (design §13): each generation
        // can trigger an LLM call, so this is deliberately stricter
        // than a generic API limit. Keyed by user, falling back to IP
        // for the (theoretically unreachable, auth:sanctum-protected)
        // unauthenticated case.
        RateLimiter::for('patient-summary', function (Request $request) {
            return Limit::perMinute(5)
                ->by($request->user()?->id ?? $request->ip())
                ->response(function (Request $request, array $headers) {
                    ActivityLogger::log(
                        'security.rate_limited',
                        'Limite de génération de résumés IA dépassée',
                        null,
                        $request->user()
                    );
                    return response()->json(['message' => 'Too many requests.'], 429, $headers);
                });
        });
    }
}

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

        // OWASP A04: rate limiting by design — these were previously
        // unthrottled entirely (account creation, password changes, heavy
        // proxied uploads, bulk imports, backup exports, the public news
        // aggregator). Grouped by cost/sensitivity rather than one limiter
        // per route.
        RateLimiter::for('account-security', function (Request $request) {
            return Limit::perMinute(10)
                ->by($request->user()?->id ?? $request->ip())
                ->response(function (Request $request, array $headers) {
                    ActivityLogger::log(
                        'security.rate_limited',
                        'Limite d\'actions de compte dépassée sur ' . $request->path()
                    );
                    return response()->json(['message' => 'Too many requests.'], 429, $headers);
                });
        });

        // OWASP A07 : deuxième étape de connexion. Un TOTP ne fait que 6
        // chiffres (10^6 possibilités, et la fenêtre de validation en couvre
        // plusieurs) — sans limite stricte, il serait brute-forçable en
        // quelques heures. Clé sur le défi lui-même : chaque tentative de
        // connexion dispose de son propre quota, un attaquant ne peut pas
        // épuiser celui d'un utilisateur légitime.
        RateLimiter::for('two-factor', function (Request $request) {
            return Limit::perMinute(5)
                ->by($request->input('challenge') ?: $request->ip())
                ->response(function (Request $request, array $headers) {
                    ActivityLogger::log(
                        'security.rate_limited',
                        'Limite de tentatives de double authentification dépassée'
                    );
                    return response()->json(['message' => 'Too many requests.'], 429, $headers);
                });
        });

        RateLimiter::for('heavy-upload', function (Request $request) {
            return Limit::perMinute(20)
                ->by($request->user()?->id ?? $request->ip())
                ->response(function (Request $request, array $headers) {
                    ActivityLogger::log(
                        'security.rate_limited',
                        'Limite d\'envois de fichiers dépassée sur ' . $request->path()
                    );
                    return response()->json(['message' => 'Too many requests.'], 429, $headers);
                });
        });

        RateLimiter::for('bulk-import', function (Request $request) {
            return Limit::perMinute(10)
                ->by($request->user()?->id ?? $request->ip())
                ->response(function (Request $request, array $headers) {
                    ActivityLogger::log(
                        'security.rate_limited',
                        'Limite d\'imports en masse dépassée'
                    );
                    return response()->json(['message' => 'Too many requests.'], 429, $headers);
                });
        });

        RateLimiter::for('backup-ops', function (Request $request) {
            return Limit::perMinute(5)
                ->by($request->user()?->id ?? $request->ip())
                ->response(function (Request $request, array $headers) {
                    ActivityLogger::log(
                        'security.rate_limited',
                        'Limite d\'opérations de sauvegarde dépassée'
                    );
                    return response()->json(['message' => 'Too many requests.'], 429, $headers);
                });
        });

        // Unauthenticated route (public reference data, see A01 §8) —
        // keyed by IP only, protects the 8 external sources it aggregates
        // from being hammered via ?refresh=true.
        RateLimiter::for('news-feed', function (Request $request) {
            return Limit::perMinute(10)
                ->by($request->ip())
                ->response(function (Request $request, array $headers) {
                    ActivityLogger::log(
                        'security.rate_limited',
                        'Limite d\'agrégation d\'actualités dépassée'
                    );
                    return response()->json(['message' => 'Too many requests.'], 429, $headers);
                });
        });
    }
}

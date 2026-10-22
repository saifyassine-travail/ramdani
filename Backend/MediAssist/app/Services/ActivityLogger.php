<?php

namespace App\Services;

use App\Models\ActivityLog;
use App\Models\AppNotification;
use App\Models\User;
use Illuminate\Support\Facades\Log;

/**
 * Records who did what. Resolves the acting user from the Sanctum bearer token —
 * which works even on routes that aren't behind the auth:sanctum middleware,
 * because the frontend attaches the token to every request.
 */
class ActivityLogger
{
    /**
     * Write one audit entry. Never throws: auditing must not break the action
     * being audited.
     */
    public static function log(string $action, string $description, $subject = null, ?User $user = null): ?ActivityLog
    {
        try {
            $user ??= self::actingUser();
            $cleanDescription = self::sanitizeForLog($description);

            $entry = ActivityLog::create([
                'user_id'      => $user?->id,
                'user_name'    => self::sanitizeForLog($user?->name),
                'action'       => $action,
                'description'  => $cleanDescription,
                'subject_type' => $subject ? class_basename($subject) : null,
                'subject_id'   => $subject ? (string) ($subject->getKey() ?? null) : null,
                'ip_address'   => request()?->ip(),
            ]);

            // Defense in depth (OWASP C9) : les événements de sécurité vont
            // aussi dans un fichier dédié, séparé de la table activity_logs
            // — un attaquant qui altère la base doit alors aussi compromettre
            // le filesystem pour effacer complètement ses traces. Utilise la
            // description déjà assainie : sans ça, un \r\n dans une valeur
            // utilisateur casserait quand même l'intégrité ligne-par-ligne
            // de ce fichier, même si la table activity_logs, elle, est propre.
            if (str_starts_with($action, 'security.')) {
                $context = [
                    'description' => $cleanDescription,
                    'user_id' => $user?->id,
                    'ip' => request()?->ip(),
                ];

                Log::channel('security')->info($action, $context);

                // Alerting externe (OWASP A09) : inactif tant que
                // LOG_SLACK_WEBHOOK_URL est vide — le canal 'slack' lèverait
                // une exception sur une URL absente. try/catch DÉDIÉ : un
                // webhook injoignable (réseau coupé, URL révoquée) ne doit
                // jamais faire échouer l'action auditée ni masquer les deux
                // écritures ci-dessus, qui sont la vraie piste d'audit.
                if (!empty(config('logging.channels.slack.url'))) {
                    try {
                        Log::channel('slack')->critical($action, $context);
                    } catch (\Throwable $e) {
                        Log::warning('ActivityLogger: alerte Slack non envoyée: ' . $e->getMessage());
                    }
                }
            }

            return $entry;
        } catch (\Throwable $e) {
            Log::warning('ActivityLogger::log failed: ' . $e->getMessage());
            return null;
        }
    }

    /**
     * Retire les caractères de contrôle (dont \r\n) d'une chaîne avant de
     * l'écrire dans un journal — empêche l'injection de fausses entrées de
     * log ou la corruption de l'affichage/export (OWASP C9). Échappe plutôt
     * que supprime le contenu utile : remplace par un espace, ne tronque
     * l'information que si elle dépasse $maxLength.
     */
    private static function sanitizeForLog(?string $value, int $maxLength = 500): ?string
    {
        if ($value === null) {
            return null;
        }

        $clean = preg_replace('/[\x00-\x1F\x7F]/', ' ', $value);

        return mb_substr(trim($clean), 0, $maxLength);
    }

    /**
     * The authenticated user behind the current request, resolved via the Sanctum
     * guard so it works on both protected and unprotected routes.
     */
    public static function actingUser(): ?User
    {
        try {
            return auth('sanctum')->user() ?? auth()->user();
        } catch (\Throwable $e) {
            return null;
        }
    }

    /**
     * Called by EnsureRole / EnsurePermission whenever an authenticated user
     * is denied by a 403 — i.e. someone with a valid session tried a page or
     * action they're not allowed to use, as opposed to a bare "not logged
     * in" 401 (which every bot/crawler produces and isn't worth logging).
     * Writes an audit entry AND raises a bell notification so an admin
     * actually sees it, not just someone who happens to browse the log.
     *
     * $method/$path default to the current Laravel request, but are passed
     * explicitly by ActivityController::reportPageAccessDenied() — there,
     * "the request" is a self-report call to a logging endpoint, not the
     * frontend page the user actually tried to open, which the frontend
     * sends as data instead.
     */
    public static function logAccessDenied(User $user, string $requirement, string $requirementLabel, ?string $method = null, ?string $path = null): void
    {
        $method ??= request()?->method() ?? '?';
        $path   ??= request()?->path() ?? '?';

        self::log(
            'security.access_denied',
            "{$user->name} ({$user->role}) a tenté d'accéder à {$method} /{$path} — {$requirementLabel} requis.",
            $user,
            $user,
        );

        AppNotification::record(
            'security',
            'Tentative d\'accès non autorisée',
            "{$user->name} ({$user->role}) a tenté d'accéder à une ressource nécessitant : {$requirementLabel}.",
            'warning',
            null,
            ['user_id' => $user->id, 'method' => $method, 'path' => $path, 'requirement' => $requirement],
        );
    }
}

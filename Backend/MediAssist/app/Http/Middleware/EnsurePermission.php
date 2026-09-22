<?php

namespace App\Http\Middleware;

use App\Services\ActivityLogger;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsurePermission
{
    /**
     * Admins always pass. Everyone else needs $permission in their
     * `permissions` JSON column — stored as a plain JSON string (see
     * SettingsController::updateUserPermissions), not cast to array on the
     * model, so it's decoded here rather than relying on Eloquent casting.
     */
    public function handle(Request $request, Closure $next, string $permission): Response
    {
        $user = $request->user();

        if (!$user) {
            return response()->json(['success' => false, 'message' => 'Non authentifié'], 401);
        }

        if ($user->role === 'admin') {
            return $next($request);
        }

        $permissions = json_decode($user->permissions ?? '', true);

        if (!is_array($permissions) || !in_array($permission, $permissions, true)) {
            ActivityLogger::logAccessDenied($user, $permission, "permission « {$permission} »");

            return response()->json([
                'success' => false,
                'message' => "Vous n'avez pas la permission d'accéder à cette ressource.",
            ], 403);
        }

        return $next($request);
    }
}

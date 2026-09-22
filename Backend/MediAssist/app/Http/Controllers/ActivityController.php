<?php

namespace App\Http\Controllers;

use App\Models\ActivityLog;
use App\Models\AppNotification;
use App\Services\ActivityLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ActivityController extends Controller
{
    /**
     * Permission keys the frontend's page guard (lib/permissions.ts) can
     * report — kept in sync with that file. Anything else is rejected so
     * this self-report endpoint can't be used to write arbitrary log text.
     */
    private const KNOWN_PERMISSIONS = [
        'dashboard', 'medecin', 'patients', 'medicaments', 'stock',
        'analyses', 'research', 'letters', 'statistics', 'settings',
    ];

    /**
     * The frontend's own page guard (components/layout-wrapper.tsx) blocks
     * rendering a page the user lacks permission for — which means the real
     * API for that page is never called, so EnsurePermission never fires and
     * nothing gets logged. The frontend calls this instead, right when it
     * shows its own "Accès refusé" screen, so a blocked page NAVIGATION is
     * audited exactly like a blocked API CALL.
     * POST /api/security/log-page-access-denied  { path, permission }
     */
    public function reportPageAccessDenied(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'path'       => 'required|string|max:255',
            'permission' => 'required|string|in:' . implode(',', self::KNOWN_PERMISSIONS),
        ]);

        $user = $request->user();

        // Only log if the user genuinely lacks it — don't let a client-side
        // bug or a tampered request write false "denied" entries.
        if ($user->role !== 'admin') {
            $permissions = json_decode($user->permissions ?? '', true);
            $hasIt = is_array($permissions) && in_array($validated['permission'], $permissions, true);

            if (!$hasIt) {
                ActivityLogger::logAccessDenied(
                    $user,
                    $validated['permission'],
                    "permission « {$validated['permission']} » (page)",
                    'GET',
                    ltrim($validated['path'], '/'),
                );
            }
        }

        return response()->json(['success' => true]);
    }

    /**
     * Paginated audit log (admin only). Supports ?q=, ?action=, ?user_id=,
     * ?from=, ?to=, ?page=.
     * GET /api/activity-logs
     */
    public function logs(Request $request): JsonResponse
    {
        $query = ActivityLog::query()->orderByDesc('created_at');

        if ($q = $request->query('q')) {
            $query->where(function ($sub) use ($q) {
                $sub->where('description', 'like', "%{$q}%")
                    ->orWhere('user_name', 'like', "%{$q}%")
                    ->orWhere('action', 'like', "%{$q}%");
            });
        }
        if ($action = $request->query('action')) {
            $query->where('action', 'like', $action . '%');
        }
        if ($userId = $request->query('user_id')) {
            $query->where('user_id', $userId);
        }
        if ($from = $request->query('from')) {
            $query->whereDate('created_at', '>=', $from);
        }
        if ($to = $request->query('to')) {
            $query->whereDate('created_at', '<=', $to);
        }

        $logs = $query->paginate(30);

        return response()->json([
            'success' => true,
            'data'    => $logs->items(),
            'meta'    => [
                'current_page' => $logs->currentPage(),
                'last_page'    => $logs->lastPage(),
                'total'        => $logs->total(),
                'per_page'     => $logs->perPage(),
            ],
        ]);
    }

    /**
     * Recent notifications + unread count (admin only).
     * GET /api/notifications
     */
    public function notifications(Request $request): JsonResponse
    {
        $notifications = AppNotification::orderByDesc('created_at')->limit(30)->get();
        $unread        = AppNotification::whereNull('read_at')->count();

        return response()->json([
            'success'      => true,
            'notifications' => $notifications,
            'unread_count' => $unread,
        ]);
    }

    /**
     * Mark one notification read.
     * POST /api/notifications/{id}/read
     */
    public function markRead(Request $request, $id): JsonResponse
    {
        AppNotification::where('id', $id)->whereNull('read_at')->update(['read_at' => now()]);

        return response()->json(['success' => true]);
    }

    /**
     * Mark every notification read.
     * POST /api/notifications/read-all
     */
    public function markAllRead(Request $request): JsonResponse
    {
        AppNotification::whereNull('read_at')->update(['read_at' => now()]);

        return response()->json(['success' => true]);
    }
}

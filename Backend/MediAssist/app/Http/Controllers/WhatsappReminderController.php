<?php

namespace App\Http\Controllers;

use App\Models\WhatsappReminderSetting;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;

/**
 * Settings -> Rappels WhatsApp.
 *
 * Laravel owns the settings row; the Python reminder service owns sending and
 * is the only place the Meta credentials live. So anything needing the token
 * (the template's review status, submitting a new wording) is proxied to it
 * rather than reimplemented here with a second copy of the secret.
 */
class WhatsappReminderController extends Controller
{
    /** Internal compose hostname; the service publishes no port. */
    private function serviceUrl(string $path): string
    {
        $base = rtrim(env('WHATSAPP_REMINDER_URL', 'http://whatsapp-reminder:8200'), '/');

        return $base . $path;
    }

    /**
     * Everything the page shows: the stored settings plus the live state —
     * is the poller running, are credentials present, and what does Meta say
     * about the template. Reported together because reminders only actually
     * go out when all of them line up.
     */
    public function show(Request $request)
    {
        $settings = WhatsappReminderSetting::current();

        $live = null;
        $liveError = null;
        try {
            // check_template=0 skips the outbound Meta call, for a fast page
            // load when the caller only wants the stored values.
            $query = $request->boolean('skip_template') ? '?check_template=0' : '';
            $response = Http::timeout(35)->get($this->serviceUrl('/api/status' . $query));
            if ($response->successful()) {
                $live = $response->json();
            } else {
                $liveError = "service répond {$response->status()}";
            }
        } catch (\Throwable $e) {
            // The service being down must not break the Settings page: the
            // stored values are still worth showing, with the reason attached.
            Log::warning('whatsapp-reminder status unavailable: ' . $e->getMessage());
            $liveError = 'service de rappel injoignable';
        }

        // Keep the cached status column in step with what Meta just said, so
        // the badge survives a later page load while the service is down.
        if ($live && isset($live['template']['status'])) {
            $mapped = $this->mapMetaStatus($live['template']['status']);
            if ($mapped !== null && $mapped !== $settings->template_status) {
                $settings->forceFill([
                    'template_status' => $mapped,
                    'template_status_detail' => $live['template']['rejected_reason'] ?? null,
                    'template_status_checked_at' => now(),
                ])->save();
            }
        }

        return response()->json([
            'success' => true,
            'settings' => $settings,
            'live' => $live,
            'live_error' => $liveError,
        ]);
    }

    /** Meta's vocabulary -> ours. Unknown values are left alone, not guessed. */
    private function mapMetaStatus(?string $metaStatus): ?string
    {
        return match (strtoupper((string) $metaStatus)) {
            'APPROVED' => 'approved',
            'PENDING', 'IN_APPEAL', 'PENDING_DELETION' => 'pending',
            'REJECTED', 'DISABLED', 'PAUSED' => 'rejected',
            'NOT_FOUND' => 'draft',
            default => null,
        };
    }

    public function update(Request $request)
    {
        $validated = $request->validate([
            'enabled' => 'sometimes|boolean',
            'send_hour' => 'sometimes|integer|min:0|max:23',
            'send_minute' => 'sometimes|integer|min:0|max:59',
            // 0 switches the advance reminder off; 7 is a week, past which a
            // reminder stops being a reminder.
            'days_before' => 'sometimes|integer|min:0|max:7',
            'same_day_reminder' => 'sometimes|boolean',
            'appointment_types' => ['sometimes', Rule::in(['all', 'Consultation', 'Control'])],
            'message' => 'sometimes|nullable|string|max:1024',
            'template_name' => 'sometimes|string|max:128|regex:/^[a-z0-9_]+$/',
            'template_lang' => 'sometimes|string|max:8',
        ]);

        $settings = WhatsappReminderSetting::current();

        // A changed wording is no longer the approved one, so the badge must
        // stop claiming "validé" before anyone resubmits it. Compared against
        // the stored value, since that is what was last submitted.
        if (array_key_exists('message', $validated)
            && trim((string) $validated['message']) !== trim((string) $settings->message)) {
            $validated['template_status'] = 'draft';
            $validated['template_status_detail'] = null;
        }

        $settings->fill($validated)->save();

        return response()->json(['success' => true, 'settings' => $settings->fresh()]);
    }

    /**
     * Who the next batch would message, computed by the service's own batch in
     * dry-run so it cannot disagree with what really gets sent.
     */
    public function preview()
    {
        try {
            $response = Http::timeout(60)->get($this->serviceUrl('/api/preview'));
        } catch (\Throwable $e) {
            return response()->json(['success' => false, 'message' => 'Service de rappel injoignable'], 503);
        }

        if (! $response->successful()) {
            return response()->json(['success' => false, 'message' => 'Aperçu indisponible'], 502);
        }

        return response()->json(['success' => true, 'preview' => $response->json()]);
    }

    /**
     * Submit the wording to Meta for review.
     *
     * This creates a real template on the clinic's WhatsApp Business Account
     * and cannot be undone from here — Meta rejects re-submitting the same
     * name and language, so it is reachable only from an explicit action.
     */
    public function submitTemplate(Request $request)
    {
        $settings = WhatsappReminderSetting::current();

        if (! trim((string) $settings->message)) {
            return response()->json([
                'success' => false,
                'message' => "Écrivez d'abord le message avant de le soumettre.",
            ], 422);
        }

        try {
            $response = Http::timeout(90)->post($this->serviceUrl('/api/template/submit'), [
                'template_name' => $settings->template_name,
                'template_lang' => $settings->template_lang,
                'message' => $settings->message,
            ]);
        } catch (\Throwable $e) {
            Log::error('whatsapp template submit failed: ' . $e->getMessage());

            return response()->json(['success' => false, 'message' => 'Service de rappel injoignable'], 503);
        }

        if (! $response->successful()) {
            return response()->json([
                'success' => false,
                'message' => $response->json('error') ?? 'Soumission refusée par WhatsApp',
            ], $response->status() === 400 ? 422 : 502);
        }

        $settings->forceFill([
            'template_status' => 'pending',
            'template_status_detail' => null,
            'template_submitted_at' => now(),
            'template_status_checked_at' => now(),
        ])->save();

        return response()->json(['success' => true, 'settings' => $settings->fresh()]);
    }
}

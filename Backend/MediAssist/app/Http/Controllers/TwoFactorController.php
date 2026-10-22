<?php

namespace App\Http\Controllers;

use App\Services\ActivityLogger;
use App\Services\TwoFactorService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

/**
 * Enrôlement et vérification du second facteur TOTP (OWASP A07).
 *
 * L'échange du défi contre un token (loginChallenge) est la seule action
 * publique : elle est protégée par throttle:two-factor côté routes, un code
 * TOTP ne faisant que 6 chiffres.
 */
class TwoFactorController extends Controller
{
    public function __construct(private readonly TwoFactorService $twoFactor) {}

    /**
     * Génère un secret et le QR à scanner. Le secret est stocké mais PAS
     * encore confirmé : tant que confirm() n'a pas validé un premier code,
     * la connexion reste inchangée — un enrôlement abandonné ne verrouille
     * donc jamais le compte.
     */
    public function enroll(Request $request)
    {
        $user = $request->user();

        if ($user->hasTwoFactorEnabled()) {
            return response()->json([
                'success' => false,
                'message' => 'La double authentification est déjà active.',
            ], 422);
        }

        $secret = $this->twoFactor->generateSecret();
        $user->two_factor_secret = $secret;
        $user->save();

        return response()->json([
            'success' => true,
            // Le secret en clair est renvoyé UNE fois, pour la saisie
            // manuelle si le QR ne peut pas être scanné.
            'secret' => $secret,
            'qr_code' => $this->twoFactor->qrCodeDataUri($user, $secret),
        ]);
    }

    /**
     * Valide un premier code, active réellement le second facteur, et
     * renvoie les codes de récupération — affichés une seule fois.
     */
    public function confirm(Request $request)
    {
        $validated = $request->validate([
            'code' => ['required', 'string'],
        ]);

        $user = $request->user();

        if (!$user->two_factor_secret) {
            return response()->json([
                'success' => false,
                'message' => 'Aucun enrôlement en cours.',
            ], 422);
        }

        if (!$this->twoFactor->verifyCode($user->two_factor_secret, $validated['code'])) {
            ActivityLogger::log('security.2fa_failed', 'Code invalide lors de l\'activation de la double authentification', null, $user);

            return response()->json([
                'success' => false,
                'message' => 'Code invalide.',
            ], 422);
        }

        $recoveryCodes = $this->twoFactor->generateRecoveryCodes();
        $user->two_factor_recovery_codes = $recoveryCodes;
        $user->two_factor_confirmed_at = now();
        $user->save();

        ActivityLogger::log('auth.2fa_enabled', 'Double authentification activée', null, $user);

        return response()->json([
            'success' => true,
            'message' => 'Double authentification activée.',
            // Montrés une seule fois : ils ne sont plus jamais réaffichés.
            'recovery_codes' => $recoveryCodes,
        ]);
    }

    /**
     * Désactive le second facteur. Exige le mot de passe courant : sans ça,
     * un token volé suffirait à retirer la protection qu'il est censé
     * contourner.
     */
    public function disable(Request $request)
    {
        $validated = $request->validate([
            'password' => ['required', 'string'],
        ]);

        $user = $request->user();

        if (!Hash::check($validated['password'], $user->password)) {
            ActivityLogger::log('security.2fa_failed', 'Mot de passe invalide lors de la désactivation de la double authentification', null, $user);

            return response()->json([
                'success' => false,
                'message' => 'Mot de passe invalide.',
            ], 422);
        }

        $user->two_factor_secret = null;
        $user->two_factor_recovery_codes = null;
        $user->two_factor_confirmed_at = null;
        $user->save();

        ActivityLogger::log('auth.2fa_disabled', 'Double authentification désactivée', null, $user);

        return response()->json([
            'success' => true,
            'message' => 'Double authentification désactivée.',
        ]);
    }

    /**
     * Deuxième étape de la connexion : échange un défi + un code (TOTP ou
     * code de récupération) contre le token Sanctum.
     */
    public function loginChallenge(Request $request)
    {
        $validated = $request->validate([
            'challenge' => ['required', 'string'],
            'code' => ['required', 'string'],
            'device_name' => ['sometimes', 'string', 'max:255'],
        ]);

        $user = $this->twoFactor->resolveChallenge($validated['challenge']);

        if (!$user) {
            return response()->json([
                'success' => false,
                'message' => 'Session de connexion expirée. Reconnectez-vous.',
            ], 422);
        }

        $code = trim($validated['code']);
        $viaRecoveryCode = false;

        if (!$this->twoFactor->verifyCode($user->two_factor_secret, $code)) {
            // Repli sur un code de récupération (téléphone perdu).
            if (!$this->twoFactor->consumeRecoveryCode($user, $code)) {
                ActivityLogger::log('security.2fa_failed', 'Code de double authentification invalide', null, $user);

                return response()->json([
                    'success' => false,
                    'message' => 'Code invalide.',
                ], 422);
            }
            $viaRecoveryCode = true;
        }

        // Défi consommé : usage strictement unique, pas de rejeu possible.
        $this->twoFactor->forgetChallenge($validated['challenge']);

        $token = $user->createToken($request->input('device_name', 'auth-token'))->plainTextToken;

        ActivityLogger::log(
            'auth.login',
            'Connexion de ' . $user->name . ($viaRecoveryCode ? ' (code de récupération)' : ' (2FA)'),
            $user,
            $user
        );

        $remaining = count($user->two_factor_recovery_codes ?? []);

        return response()->json([
            'success' => true,
            'user' => $user,
            'token' => $token,
            // Prévient l'utilisateur avant l'épuisement complet : sans code
            // de récupération restant ET sans téléphone, le compte devient
            // inaccessible.
            'recovery_codes_remaining' => $viaRecoveryCode ? $remaining : null,
        ]);
    }
}

<?php

namespace App\Services;

use App\Models\User;
use BaconQrCode\Renderer\Image\SvgImageBackEnd;
use BaconQrCode\Renderer\ImageRenderer;
use BaconQrCode\Renderer\RendererStyle\RendererStyle;
use BaconQrCode\Writer;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use PragmaRX\Google2FA\Google2FA;

/**
 * Second facteur TOTP (OWASP A07).
 *
 * TOTP et non code par email : aucun SMTP n'est configuré dans ce projet
 * (config/mail.php retombe sur le driver 'log'), donc un code par email ne
 * partirait nulle part. TOTP ne dépend d'aucun service externe.
 */
class TwoFactorService
{
    /** Durée de vie d'un défi de connexion, en secondes. */
    private const CHALLENGE_TTL = 300;

    /** Nombre de codes de récupération générés à la confirmation. */
    private const RECOVERY_CODE_COUNT = 8;

    public function __construct(private readonly Google2FA $google2fa) {}

    public function generateSecret(): string
    {
        return $this->google2fa->generateSecretKey();
    }

    /**
     * QR code au format SVG, encodé en data-URI pour être affiché
     * directement dans un <img> sans route de service dédiée.
     */
    public function qrCodeDataUri(User $user, string $secret): string
    {
        $otpauthUrl = $this->google2fa->getQRCodeUrl(
            config('app.name', 'MediAssist'),
            $user->email,
            $secret
        );

        $writer = new Writer(new ImageRenderer(new RendererStyle(256), new SvgImageBackEnd()));

        return 'data:image/svg+xml;base64,' . base64_encode($writer->writeString($otpauthUrl));
    }

    /**
     * Fenêtre de 1 intervalle (±30 s) : tolère une horloge légèrement
     * décalée sur le téléphone sans élargir inutilement la surface de
     * brute-force (celle-ci est traitée par le rate limiting).
     */
    public function verifyCode(string $secret, string $code): bool
    {
        return (bool) $this->google2fa->verifyKey($secret, $code, 1);
    }

    /**
     * @return array<int, string> codes à usage unique, montrés une seule fois
     */
    public function generateRecoveryCodes(): array
    {
        return collect(range(1, self::RECOVERY_CODE_COUNT))
            ->map(fn () => Str::upper(Str::random(5) . '-' . Str::random(5)))
            ->all();
    }

    /**
     * Consomme un code de récupération s'il est valide. Comparaison en temps
     * constant, et le code est retiré de la liste (usage unique strict).
     */
    public function consumeRecoveryCode(User $user, string $candidate): bool
    {
        $codes = $user->two_factor_recovery_codes ?? [];

        foreach ($codes as $index => $code) {
            if (hash_equals($code, $candidate)) {
                unset($codes[$index]);
                $user->two_factor_recovery_codes = array_values($codes);
                $user->save();

                return true;
            }
        }

        return false;
    }

    /**
     * Défi de connexion : l'utilisateur a prouvé son mot de passe mais pas
     * encore son second facteur. On ne lui donne AUCUN token à ce stade —
     * seulement un identifiant opaque, à courte durée de vie, qui référence
     * son compte côté serveur. Le mot de passe n'a donc pas à être renvoyé
     * une seconde fois, et rien d'exploitable ne transite.
     */
    public function startChallenge(User $user): string
    {
        $challenge = Str::random(64);
        Cache::put($this->challengeKey($challenge), $user->id, self::CHALLENGE_TTL);

        return $challenge;
    }

    public function resolveChallenge(string $challenge): ?User
    {
        $userId = Cache::get($this->challengeKey($challenge));

        return $userId ? User::find($userId) : null;
    }

    /** Usage unique : un défi consommé ne peut plus être rejoué. */
    public function forgetChallenge(string $challenge): void
    {
        Cache::forget($this->challengeKey($challenge));
    }

    private function challengeKey(string $challenge): string
    {
        return '2fa_challenge:' . hash('sha256', $challenge);
    }
}

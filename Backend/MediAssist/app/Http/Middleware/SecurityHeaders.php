<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class SecurityHeaders
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'DENY');
        $response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');
        $response->headers->set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');

        // Content-Security-Policy (OWASP C8) : applique globalement. Cette
        // API n'a qu'une seule vue Blade (resources/views/welcome.blade.php,
        // la page par défaut de Laravel) et aucun <script> inline nulle
        // part côté serveur — script-src peut donc rester strict ici, sans
        // 'unsafe-inline' (contrairement au frontend Next.js, où du CSS
        // inline React force un compromis sur style-src — voir
        // docs/SECURITE-C8-*.md).
        $response->headers->set('Content-Security-Policy', implode('; ', [
            "default-src 'self'",
            "script-src 'self'",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data:",
            "connect-src 'self'",
            "font-src 'self'",
            "object-src 'none'",
            "frame-ancestors 'none'",
            "base-uri 'self'",
            "form-action 'self'",
        ]));

        // Strict-Transport-Security : uniquement quand la requête est
        // réellement en HTTPS (directement ou via un proxy TLS-terminating
        // déclaré dans TrustProxies) — l'émettre en HTTP simple n'a aucun
        // effet protecteur et pourrait piéger un déploiement dev/local qui
        // n'a pas encore de certificat.
        if ($request->isSecure()) {
            $response->headers->set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }

        return $response;
    }
}

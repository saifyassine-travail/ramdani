<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias([
            'role' => \App\Http\Middleware\EnsureRole::class,
            'permission' => \App\Http\Middleware\EnsurePermission::class,
        ]);

        // This app is a JSON API with no web login page: Laravel's default
        // guest-redirect target is a "login" named route that doesn't exist
        // here, which would turn every 401 into a 500. Never redirect.
        $middleware->redirectGuestsTo(fn () => null);

        // OWASP: without this, $request->isSecure() never detects HTTPS
        // behind a reverse proxy (nginx terminates TLS, Laravel only ever
        // sees plain HTTP internally) — the conditional HSTS header in
        // SecurityHeaders (round C8) would never actually fire in
        // production. '*' is safe here: nginx is this container's only
        // network entry point, never directly reachable by an external
        // client.
        $middleware->trustProxies(at: '*');

        $middleware->append(\App\Http\Middleware\SecurityHeaders::class);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // This app is a JSON API with no web login page: every /api/* request
        // must get a JSON error response (401/403/404/...), never a redirect
        // to a "login" named route that doesn't exist (which throws a 500).
        $exceptions->shouldRenderJsonWhen(function ($request, \Throwable $e) {
            return $request->is('api/*') || $request->expectsJson();
        });
    })->create();

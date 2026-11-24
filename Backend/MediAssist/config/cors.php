<?php

return [
    'paths' => ['api/*', 'sanctum/csrf-cookie', 'login', 'logout', 'storage/*'],
    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    'allowed_origins' => array_values(array_filter([
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        'http://localhost:3001',
        'http://127.0.0.1:3001',
        // Expo web dev server (browser preview of the Mobile/ app) — native
        // Expo Go / device builds aren't subject to CORS, only this target is.
        'http://localhost:8081',
        'http://127.0.0.1:8081',
        // Production/LAN frontend origin, if any — never hardcode a specific
        // IP here (OWASP C8: was a stale 192.168.x.x address before).
        env('FRONTEND_URL'),
    ])),
	'allowed_headers' => ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With', 'X-XSRF-TOKEN'],
	// No custom response header is read by any client (frontend/mobile) —
	// confirmed by grepping for response.headers.get(...) usage. '*' was
	// broader than needed.
	'exposed_headers' => [],
	'max_age' => 86400,
	// Auth is 100% Bearer-token (Authorization header), never cookie-based
	// cross-origin — confirmed no `credentials: 'include'`/cookie usage in
	// Frontend/. Cookies (Sanctum stateful) aren't part of this app's actual
	// traffic, so there is no reason to allow them cross-origin.
	'supports_credentials' => false,

];


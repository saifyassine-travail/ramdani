<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    */

    'postmark' => [
        'token' => env('POSTMARK_TOKEN'),
    ],

    'resend' => [
        'key' => env('RESEND_KEY'),
    ],

    'ses' => [
        'key'    => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel'              => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    // Google OAuth (Socialite) + Drive API credentials
    'google' => [
        'client_id'     => env('GOOGLE_CLIENT_ID'),
        'client_secret' => env('GOOGLE_CLIENT_SECRET'),
        'redirect'      => env('GOOGLE_REDIRECT_URI', 'http://127.0.0.1:8000/auth/google/callback'),
    ],

    // CIN OCR microservice (Backend/extraction-service)
    'extraction' => [
        'url' => env('EXTRACTION_SERVICE_URL', 'http://extraction:8100'),
    ],

    // Patient-summary-ai microservice (Django) — see DjangoSummaryClient.
    // api_key has no default on purpose: never fall back to an empty
    // string, an empty X-API-Key would just be rejected by Django anyway
    // but making the misconfiguration explicit here is safer.
    'django_ai' => [
        'base_uri'        => env('DJANGO_AI_BASE_URL', 'http://127.0.0.1:8002'),
        'api_key'         => env('DJANGO_AI_API_KEY'),
        'timeout'         => env('DJANGO_AI_TIMEOUT', 25),
        'connect_timeout' => env('DJANGO_AI_CONNECT_TIMEOUT', 5),
    ],

];

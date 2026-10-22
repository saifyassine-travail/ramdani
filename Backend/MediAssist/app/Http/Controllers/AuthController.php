<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;
use App\Models\User;
use App\Models\AppNotification;
use App\Services\ActivityLogger;
use App\Services\TwoFactorService;

class AuthController extends Controller
{
    public function register(Request $request)
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'email' => 'required|string|email|unique:users',
            'password' => ['required', 'string', 'confirmed', Password::min(8)->uncompromised()],
        ]);

        $user = User::create([
            'name' => $validated['name'],
            'email' => $validated['email'],
            'password' => Hash::make($validated['password']),
        ]);

        $token = $user->createToken('auth-token')->plainTextToken;

        return response()->json(['user' => $user, 'token' => $token], 201);
    }

    public function login(Request $request)
    {
        $credentials = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required'],
            'device_name' => ['sometimes', 'string', 'max:255'],
        ]);

        if (!Auth::attempt(['email' => $credentials['email'], 'password' => $credentials['password']])) {
            // OWASP C9 : trace un échec de connexion (aucun user_id — le
            // compte n'est pas résolu ici, seulement l'email tenté + l'IP,
            // capturée automatiquement par ActivityLogger::log).
            ActivityLogger::log(
                'security.login_failed',
                "Échec de connexion pour {$credentials['email']}"
            );
            return response()->json(['message' => 'Invalid credentials'], 401);
        }

        $user = Auth::user();

        // OWASP A07 : mot de passe validé, mais si le second facteur est
        // actif on n'émet AUCUN token ici. On renvoie un défi opaque à
        // courte durée de vie ; le token n'est délivré qu'après vérification
        // du code par TwoFactorController::loginChallenge.
        if ($user->hasTwoFactorEnabled()) {
            return response()->json([
                'two_factor_required' => true,
                'challenge' => app(TwoFactorService::class)->startChallenge($user),
            ]);
        }

        // Issue a token scoped to this device, leaving other devices' tokens intact
        $token = $user->createToken($request->input('device_name', 'auth-token'))->plainTextToken;

        ActivityLogger::log('auth.login', "Connexion de {$user->name}", $user, $user);
        AppNotification::record(
            'account',
            'Connexion',
            "{$user->name} ({$user->role}) s'est connecté.",
            'info',
            null,
            ['user_id' => $user->id],
        );

        return response()->json(['user' => $user, 'token' => $token]);
    }

    public function logout(Request $request)
    {
        $user = $request->user();
        ActivityLogger::log('auth.logout', "Déconnexion de {$user->name}", $user, $user);
        $request->user()->currentAccessToken()->delete();
        return response()->json(['message' => 'Logged out']);
    }

    public function logoutAll(Request $request)
    {
        $user = $request->user();
        $count = $user->tokens()->count();
        $user->tokens()->delete();
        ActivityLogger::log('auth.logout_all', "Déconnexion de tous les appareils de {$user->name} ({$count} session(s))", $user, $user);
        return response()->json(['message' => 'Déconnecté de tous les appareils']);
    }

    public function user(Request $request)
    {
        return response()->json($request->user());
    }

    public function updateProfile(Request $request)
    {
        $user = $request->user();
        
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'email' => 'required|string|email|max:255|unique:users,email,' . $user->id,
            'phone' => 'nullable|string|max:255',
            'address' => 'nullable|string',
            'specialization' => 'nullable|string|max:255',
            'bio' => 'nullable|string',
            'license' => 'nullable|string|max:255',
            'experience' => 'nullable|string|max:255',
            'education' => 'nullable|string|max:255',
            'avatar' => 'nullable|string',
        ]);

        $user->update($validated);

        return response()->json([
            'success' => true,
            'user' => $user,
            'message' => 'Profile updated successfully'
        ]);
    }
}

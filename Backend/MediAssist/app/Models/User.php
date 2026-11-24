<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    /** @use HasFactory<\Database\Factories\UserFactory> */
    use HasApiTokens, HasFactory, Notifiable;

    /**
     * The attributes that are mass assignable.
     *
     * @var list<string>
     */
    protected $fillable = [
        'name', 'email', 'password',
        // 'role' et 'permissions' volontairement absents (OWASP A04) : un futur
        // `User::create($request->all())` ne doit jamais pouvoir escalader un
        // privilège par erreur. Les deux seuls points d'écriture légitimes
        // (SettingsController::createUser/updateUser) assignent ces champs
        // explicitement, propriété par propriété.
        'phone', 'address', 'specialization', 'bio', 'license', 'experience', 'education', 'avatar',
        'google_id', 'google_access_token', 'google_refresh_token', 'google_token_expires_at',
    ];

    /**
     * The attributes that should be hidden for serialization.
     *
     * @var list<string>
     */
    protected $hidden = [
        'password',
        'remember_token',
        'google_access_token',
        'google_refresh_token',
        // Ne doivent jamais partir dans une réponse JSON : le secret TOTP
        // suffit à générer des codes valides, les codes de récupération
        // court-circuitent le second facteur. Ils ne sont renvoyés qu'une
        // seule fois, explicitement, par TwoFactorController.
        'two_factor_secret',
        'two_factor_recovery_codes',
    ];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at'       => 'datetime',
            'password'                => 'hashed',
            'google_token_expires_at' => 'datetime',
            // OWASP A02/A07 : le secret TOTP est un identifiant permanent —
            // en clair dans la base, il permettrait de générer des codes
            // valides indéfiniment. Chiffré au repos, comme les codes de
            // récupération. Volontairement absents de $fillable (round A04).
            'two_factor_secret'         => 'encrypted',
            'two_factor_recovery_codes' => 'encrypted:array',
            'two_factor_confirmed_at'   => 'datetime',
        ];
    }

    /**
     * Le second facteur n'est actif que si l'enrôlement a été CONFIRMÉ par
     * un premier code valide — un secret généré puis abandonné en cours de
     * route ne doit pas verrouiller le compte.
     */
    public function hasTwoFactorEnabled(): bool
    {
        return $this->two_factor_confirmed_at !== null;
    }
}

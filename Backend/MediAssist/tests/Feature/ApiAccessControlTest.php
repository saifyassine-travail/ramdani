<?php

namespace Tests\Feature;

use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Remplace l'ExampleTest d'échafaudage de Laravel, qui affirmait que
 * GET / renvoie 200 : l'application n'a volontairement aucune route web
 * racine, et routes/web.php a justement été vidé de ses routes
 * dupliquées par le correctif OWASP A01 (elles répondaient sans aucune
 * authentification). Ce test garde ce correctif au lieu de le
 * contredire.
 */
class ApiAccessControlTest extends TestCase
{
    public static function routesProtegees(): array
    {
        return [
            'patients'    => ['/api/patients'],
            'rendez-vous' => ['/api/appointments'],
            'médicaments' => ['/api/medicaments'],
            // imbriquée dans le groupe /medecin, pas à la racine de l'API
            'statistiques'=> ['/api/medecin/statistics'],
        ];
    }

    #[DataProvider('routesProtegees')]
    public function test_une_route_api_refuse_un_appel_non_authentifie(string $uri): void
    {
        $this->getJson($uri)->assertStatus(401);
    }

    public function test_les_anciennes_routes_web_non_authentifiees_ont_disparu(): void
    {
        // Avant le correctif A01, routes/web.php exposait ces chemins sans
        // middleware : n'importe qui pouvait lister et modifier des
        // rendez-vous. Ils ne doivent plus exister du tout.
        foreach (['/appointments', '/patients/search'] as $uri) {
            $this->get($uri)->assertNotFound();
        }
    }
}

<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Garde-fou : la suite de tests ne doit JAMAIS viser autre chose que
 * SQLite en mémoire.
 *
 * Huit fichiers de tests utilisent RefreshDatabase, qui lance un
 * migrate:fresh et supprime donc toutes les tables de la base visée. Or
 * phpunit.xml déclarait DB_CONNECTION=sqlite sans force="true", et même
 * avec force="true" les entrées <env> ne mettent pas à jour $_SERVER —
 * que le helper env() de Laravel consulte en premier. Dans le conteneur
 * Docker, où docker-compose injecte DB_CONNECTION=pgsql dans $_SERVER,
 * les tests visaient la base réelle du cabinet.
 *
 * Si ce test échoue, N'EXÉCUTEZ PAS le reste de la suite : corrigez
 * d'abord phpunit.xml (entrées <server> ET <env>, toutes en force).
 */
class ConnexionGuardTest extends TestCase
{
    public function test_la_suite_vise_bien_sqlite_en_memoire(): void
    {
        $this->assertSame(
            'sqlite',
            DB::connection()->getDriverName(),
            "Les tests visent une autre base que SQLite : un test RefreshDatabase l'effacerait."
        );

        $this->assertSame(
            ':memory:',
            DB::connection()->getDatabaseName(),
            'Les tests visent une base SQLite sur disque au lieu de la mémoire.'
        );
    }

    public function test_env_est_coherent_dans_les_quatre_sources(): void
    {
        // env() lit $_SERVER puis $_ENV puis putenv() : les trois doivent
        // concorder, sinon la valeur effective dépend de l'ordre interne
        // des adaptateurs et le garde-fou ci-dessus devient fragile.
        foreach (['$_SERVER' => $_SERVER, '$_ENV' => $_ENV] as $label => $source) {
            $this->assertSame('sqlite', $source['DB_CONNECTION'] ?? null, "{$label}['DB_CONNECTION'] n'est pas sqlite");
        }

        $this->assertSame('sqlite', getenv('DB_CONNECTION'), "getenv('DB_CONNECTION') n'est pas sqlite");
        $this->assertSame('sqlite', env('DB_CONNECTION'), "env('DB_CONNECTION') n'est pas sqlite");
    }
}

<?php

namespace Database\Seeders\Concerns;

use App\Models\Patient;

/**
 * Retrouve les patients de démonstration marqués « [SIMULATION] ».
 *
 * Depuis la migration 2026_09_26_155425_encrypt_patients_notes_data, la
 * colonne patients.notes porte le cast Laravel `encrypted` : chaque
 * sauvegarde produit un texte chiffré différent, donc
 * `where('notes', '[SIMULATION]')` ne retourne plus jamais rien — ni égalité
 * ni ILIKE ne fonctionnent sur du chiffré. Le marqueur reste parfaitement
 * lisible, mais seulement après déchiffrement par le modèle : on filtre donc
 * en PHP, puis on travaille sur les identifiants obtenus.
 */
trait FindsSimulationPatients
{
    public const SIMULATION_TAG = '[SIMULATION]';

    /**
     * Identifiants des patients de simulation.
     *
     * @return array<int, int>
     */
    protected function simulationPatientIds(bool $includeArchived = true): array
    {
        return Patient::query()
            ->when(! $includeArchived, fn ($q) => $q->where('archived', false))
            ->select(['ID_patient', 'notes', 'archived'])
            ->get()
            ->filter(fn (Patient $p) => $p->notes === self::SIMULATION_TAG)
            ->pluck('ID_patient')
            ->all();
    }
}

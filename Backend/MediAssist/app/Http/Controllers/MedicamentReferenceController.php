<?php

namespace App\Http\Controllers;

use App\Models\Medicament;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Reads the national reference base (PostgreSQL schema `med_ref`) that pairs
 * the medicament.ma catalogue with the CNSS and CNOPS reimbursement lists.
 *
 * The schema is loaded separately by scripts/med-scraper/load_postgres.sh, so
 * every endpoint degrades to an empty-but-successful answer when it is absent:
 * the practice must keep working on an install where the base was never loaded.
 */
class MedicamentReferenceController extends Controller
{
    private const SCHEMA = 'med_ref';

    private function available(): bool
    {
        try {
            return DB::selectOne(
                "SELECT 1 AS ok FROM information_schema.tables
                 WHERE table_schema = ? AND table_name = 'remboursement'",
                [self::SCHEMA]
            ) !== null;
        } catch (\Throwable $e) {
            return false;
        }
    }

    private function unavailable(string $key)
    {
        return response()->json([
            'success' => true,
            'available' => false,
            $key => [],
            'message' => "Base de référence non installée (schéma med_ref).",
        ]);
    }

    /**
     * GET /api/medicaments/reference/search?q=...
     * Type-ahead over the national base, for importing a product into the
     * practice catalogue.
     */
    public function search(Request $request)
    {
        if (!$this->available()) {
            return $this->unavailable('results');
        }
        $q = trim((string) $request->query('q', ''));
        if (mb_strlen($q) < 2) {
            return response()->json(['success' => true, 'available' => true, 'results' => []]);
        }

        $rows = DB::select(
            "SELECT m.id, m.name, m.brand, m.form, m.dosage, m.presentation, m.ppv,
                    m.prix_hospitalier, m.composition, m.atc_code, m.is_princeps,
                    l.name AS laboratoire, tc.name AS classe_therapeutique,
                    EXISTS (SELECT 1 FROM " . self::SCHEMA . ".medicament_remboursement mr
                            JOIN " . self::SCHEMA . ".remboursement r
                              ON r.regime = mr.regime AND r.ean13 = mr.ean13
                            WHERE mr.medicament_id = m.id AND r.remboursable = 1) AS remboursable
             FROM " . self::SCHEMA . ".medicament m
             LEFT JOIN " . self::SCHEMA . ".laboratory l ON l.id = m.laboratory_id
             LEFT JOIN " . self::SCHEMA . ".therapeutic_class tc ON tc.id = m.therapeutic_class_id
             WHERE m.name ILIKE ? OR m.composition ILIKE ?
             ORDER BY m.name
             LIMIT 40",
            ['%' . $q . '%', '%' . $q . '%']
        );

        return response()->json(['success' => true, 'available' => true, 'results' => $rows]);
    }

    /**
     * GET /api/medicaments/reference/coverage?ids=1,2,3
     * Coverage badges for a whole page of the catalogue in one query — one
     * request per rendered page instead of one per row.
     */
    public function coverage(Request $request)
    {
        if (!$this->available()) {
            return $this->unavailable('coverage');
        }
        $ids = array_values(array_filter(array_map(
            'intval',
            explode(',', (string) $request->query('ids', ''))
        )));
        if (!$ids) {
            return response()->json(['success' => true, 'available' => true, 'coverage' => (object) []]);
        }

        $rows = DB::select(
            "SELECT m.\"ID_Medicament\" AS med_id, r.regime, r.remboursable,
                    COALESCE(r.taux, g.taux_ambulatoire) AS taux, r.base_remboursement AS base
             FROM medicaments m
             JOIN " . self::SCHEMA . ".medicament_remboursement mr ON mr.medicament_id = m.ref_id
             JOIN " . self::SCHEMA . ".remboursement r
               ON r.regime = mr.regime AND r.ean13 = mr.ean13
             JOIN " . self::SCHEMA . ".regime g ON g.code = r.regime
             WHERE m.\"ID_Medicament\" = ANY(?) AND mr.match_score >= 90",
            ['{' . implode(',', $ids) . '}']
        );

        $out = [];
        foreach ($rows as $r) {
            $out[$r->med_id][$r->regime] = [
                'remboursable' => (int) $r->remboursable === 1,
                'taux' => $r->taux === null ? null : (float) $r->taux,
                'base' => $r->base === null ? null : (float) $r->base,
            ];
        }

        return response()->json([
            'success' => true, 'available' => true,
            'coverage' => (object) $out,
        ]);
    }

    /** Resolve the reference id for a practice medicament, by link or by name. */
    private function refIdFor(Medicament $med): ?int
    {
        if ($med->ref_id) {
            return (int) $med->ref_id;
        }
        // Fall back on name + dosage so products added before the base was
        // loaded still resolve, without writing a guess into ref_id.
        $row = DB::selectOne(
            "SELECT id FROM " . self::SCHEMA . ".medicament
             WHERE upper(brand) = upper(?) AND (? = '' OR upper(COALESCE(dosage,'')) = upper(?))
             ORDER BY (ppv IS NULL), id LIMIT 1",
            [(string) ($med->brand ?: $med->name), (string) $med->dosage, (string) $med->dosage]
        );
        return $row ? (int) $row->id : null;
    }

    /**
     * GET /api/medicaments/{id}/remboursement
     * What CNSS and CNOPS reimburse on this product: base, rate, amount and
     * what the patient still pays — plus the same figures under an ALD.
     */
    public function remboursement($id)
    {
        if (!$this->available()) {
            return $this->unavailable('regimes');
        }
        try {
            $med = Medicament::findOrFail($id);
            $refId = $this->refIdFor($med);
            if (!$refId) {
                return response()->json([
                    'success' => true, 'available' => true, 'matched' => false, 'regimes' => [],
                ]);
            }

            $rows = DB::select(
                "SELECT r.regime, r.ean13, r.nom, r.dci, r.presentation, r.categorie,
                        r.remboursable, r.ppv, r.base_remboursement AS base,
                        COALESCE(r.taux, g.taux_ambulatoire) AS taux,
                        ROUND(r.base_remboursement * COALESCE(r.taux, g.taux_ambulatoire) / 100.0, 2) AS montant_rembourse,
                        GREATEST(ROUND(r.ppv - r.base_remboursement * COALESCE(r.taux, g.taux_ambulatoire) / 100.0, 2), 0) AS reste_a_charge,
                        ROUND(r.base_remboursement * g.taux_ald / 100.0, 2) AS montant_rembourse_ald,
                        GREATEST(ROUND(r.ppv - r.base_remboursement * g.taux_ald / 100.0, 2), 0) AS reste_a_charge_ald,
                        g.taux_ald, r.code_groupe, mr.match_score, mr.match_method
                 FROM " . self::SCHEMA . ".medicament_remboursement mr
                 JOIN " . self::SCHEMA . ".remboursement r
                   ON r.regime = mr.regime AND r.ean13 = mr.ean13
                 JOIN " . self::SCHEMA . ".regime g ON g.code = r.regime
                 WHERE mr.medicament_id = ? AND mr.match_score >= 90
                 ORDER BY r.regime",
                [$refId]
            );

            return response()->json([
                'success' => true, 'available' => true,
                'matched' => count($rows) > 0,
                'ref_id' => $refId,
                'regimes' => $rows,
            ]);
        } catch (\Throwable $e) {
            Log::error('remboursement error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erreur lors du calcul du remboursement'], 500);
        }
    }

    /**
     * GET /api/medicaments/{id}/equivalents
     * Three levels, most authoritative first:
     *   officiels  — same CNOPS substitution group (opposable)
     *   substituables — same DCI + dosage + form, from the catalogue
     *   meme_dci   — same active ingredient, any dosage or form
     */
    public function equivalents($id)
    {
        if (!$this->available()) {
            return $this->unavailable('officiels');
        }
        try {
            $med = Medicament::findOrFail($id);
            $refId = $this->refIdFor($med);
            if (!$refId) {
                return response()->json([
                    'success' => true, 'available' => true, 'matched' => false,
                    'source' => null,
                    'officiels' => [], 'substituables' => [], 'meme_dci' => [],
                ]);
            }

            // Le produit prescrit lui-même : c'est la référence de prix à
            // laquelle l'ordonnateur compare les équivalents (« combien moins
            // cher »), et sa DCI justifie la substitution.
            $source = DB::selectOne(
                "SELECT m.id, m.name AS nom, m.brand, m.form AS forme, m.dosage, m.presentation,
                        m.pack_size, m.ppv, m.ppv_unitaire, m.unite_conditionnement,
                        m.composition, m.is_princeps, l.name AS laboratoire,
                        tc.name AS classe_therapeutique
                 FROM " . self::SCHEMA . ".medicament m
                 LEFT JOIN " . self::SCHEMA . ".laboratory l ON l.id = m.laboratory_id
                 LEFT JOIN " . self::SCHEMA . ".therapeutic_class tc ON tc.id = m.therapeutic_class_id
                 WHERE m.id = ?",
                [$refId]
            );

            $officiels = DB::select(
                "SELECT e.equivalent_ean13 AS ean13, e.equivalent AS nom,
                        e.equivalent_dosage AS dosage, e.equivalent_forme AS forme,
                        e.equivalent_type AS type, e.equivalent_ppv AS ppv,
                        e.equivalent_base AS base, e.economie, e.economie_pct, e.code_groupe
                 FROM " . self::SCHEMA . ".medicament_remboursement mr
                 JOIN " . self::SCHEMA . ".v_equivalents_officiels e ON e.ean13 = mr.ean13
                 WHERE mr.medicament_id = ? AND mr.regime = 'CNOPS'
                 ORDER BY e.economie_pct DESC NULLS LAST
                 LIMIT 40",
                [$refId]
            );

            $substituables = DB::select(
                "SELECT b.id, b.name AS nom, b.form AS forme, b.dosage, b.presentation,
                        b.pack_size, b.ppv, b.ppv_unitaire, b.unite_conditionnement,
                        b.is_princeps, l.name AS laboratoire,
                        CASE WHEN a.ppv_unitaire > 0 AND b.unite_conditionnement = a.unite_conditionnement
                             THEN ROUND(100.0 * (a.ppv_unitaire - b.ppv_unitaire) / a.ppv_unitaire, 1) END AS economie_pct,
                        -- Écart en dirhams : seulement à conditionnement identique,
                        -- sinon on comparerait une boîte de 10 à une boîte de 30.
                        CASE WHEN b.unite_conditionnement = a.unite_conditionnement
                              AND COALESCE(b.pack_size, -1) = COALESCE(a.pack_size, -1)
                             THEN ROUND(a.ppv - b.ppv, 2) END AS economie
                 FROM " . self::SCHEMA . ".medicament a
                 JOIN " . self::SCHEMA . ".medicament b
                   ON b.equiv_key = a.equiv_key AND b.id <> a.id
                 LEFT JOIN " . self::SCHEMA . ".laboratory l ON l.id = b.laboratory_id
                 WHERE a.id = ? AND a.equiv_key <> ''
                 ORDER BY b.ppv_unitaire NULLS LAST, b.ppv NULLS LAST
                 LIMIT 40",
                [$refId]
            );

            $memeDci = DB::select(
                "SELECT b.id, b.name AS nom, b.form AS forme, b.dosage, b.presentation,
                        b.pack_size, b.ppv, b.ppv_unitaire, b.unite_conditionnement,
                        b.is_princeps, l.name AS laboratoire,
                        -- Même DCI mais dosage ou forme possiblement différents :
                        -- on ne chiffre l'écart que si tout le reste est identique.
                        CASE WHEN b.dosage = a.dosage AND b.form = a.form
                              AND b.unite_conditionnement = a.unite_conditionnement
                              AND COALESCE(b.pack_size, -1) = COALESCE(a.pack_size, -1)
                             THEN ROUND(a.ppv - b.ppv, 2) END AS economie,
                        CASE WHEN b.dosage = a.dosage AND b.form = a.form
                              AND a.ppv > 0
                              AND b.unite_conditionnement = a.unite_conditionnement
                              AND COALESCE(b.pack_size, -1) = COALESCE(a.pack_size, -1)
                             THEN ROUND(100.0 * (a.ppv - b.ppv) / a.ppv, 1) END AS economie_pct
                 FROM " . self::SCHEMA . ".medicament a
                 JOIN " . self::SCHEMA . ".medicament b
                   ON b.dci_key = a.dci_key AND b.id <> a.id
                 LEFT JOIN " . self::SCHEMA . ".laboratory l ON l.id = b.laboratory_id
                 WHERE a.id = ? AND a.dci_key <> ''
                 ORDER BY b.name
                 LIMIT 60",
                [$refId]
            );

            return response()->json([
                'success' => true, 'available' => true, 'matched' => true, 'ref_id' => $refId,
                'source' => $source,
                'officiels' => $officiels,
                'substituables' => $substituables,
                'meme_dci' => $memeDci,
            ]);
        } catch (\Throwable $e) {
            Log::error('equivalents error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erreur lors de la recherche des équivalents'], 500);
        }
    }

    /**
     * POST /api/medicaments/reference/adopt
     *   { ref_id?: int, ean13?: string, name?: string, forme?: string }
     *
     * « Adopte » un produit de la base nationale dans le catalogue du cabinet
     * et renvoie sa ligne de catalogue, pour qu'une ordonnance puisse s'y
     * rattacher immédiatement au lieu de l'inscrire « hors liste ».
     *
     * Utilisé quand le médecin remplace un médicament par un équivalent qui
     * n'avait jamais été utilisé au cabinet : le produit est créé une fois,
     * avec son prix, sa DCI et sa classe, puis réutilisé ensuite.
     *
     * Rien n'est inventé : si le produit ne peut pas être identifié avec
     * certitude dans la base nationale, la réponse le dit (`resolved: false`)
     * et l'appelant retombe sur la saisie libre.
     */
    public function adopt(Request $request)
    {
        if (!$this->available()) {
            return response()->json([
                'success' => true, 'available' => false, 'resolved' => false,
                'message' => 'Base de référence non installée (schéma med_ref).',
            ]);
        }
        $validated = $request->validate([
            'ref_id' => 'nullable|integer',
            'ean13'  => 'nullable|string|max:32',
            'name'   => 'nullable|string|max:400',
            'forme'  => 'nullable|string|max:255',
            'dosage' => 'nullable|string|max:255',
        ]);

        try {
            $refId = $this->resolveReference($validated);
            if (!$refId) {
                return response()->json([
                    'success' => true, 'available' => true, 'resolved' => false,
                    'message' => 'Produit introuvable dans la base nationale.',
                ]);
            }

            $r = DB::selectOne(
                "SELECT m.id, m.name, m.brand, m.dosage, m.composition, m.form, m.presentation,
                        m.ppv, m.prix_hospitalier, m.atc_code, m.statut,
                        l.name AS laboratoire, tc.name AS classe
                 FROM " . self::SCHEMA . ".medicament m
                 LEFT JOIN " . self::SCHEMA . ".laboratory l ON l.id = m.laboratory_id
                 LEFT JOIN " . self::SCHEMA . ".therapeutic_class tc ON tc.id = m.therapeutic_class_id
                 WHERE m.id = ?",
                [$refId]
            );
            if (!$r) {
                return response()->json([
                    'success' => true, 'available' => true, 'resolved' => false,
                    'message' => 'Produit introuvable dans la base nationale.',
                ]);
            }

            // Déjà au catalogue ? par le lien, sinon par le nom exact — pour ne
            // pas créer un doublon d'un produit saisi avant l'import de la base.
            $med = Medicament::where('ref_id', $r->id)->first()
                ?: Medicament::whereRaw('LOWER(name) = LOWER(?)', [$r->name])->first();

            $payload = [
                'ref_id'               => $r->id,
                'name'                 => $r->name,
                'brand'                => $r->brand,
                'dosage'               => $r->dosage,
                'composition'          => $r->composition,
                'price'                => $r->ppv ?? 0,
                'prix_hospitalier'     => $r->prix_hospitalier,
                'Classe_thérapeutique' => $r->classe,
                'Code_ATCv'            => $r->atc_code,
                'laboratory'           => $r->laboratoire,
                'type'                 => $r->form,
                'statut'               => $r->statut,
            ];

            if ($med) {
                // Un produit archivé que le médecin vient de choisir est remis en
                // service : sinon il resterait invisible dans le sélecteur.
                $status = $med->archived ? 'restored' : 'linked';
                $med->update($payload + ['archived' => false]);
            } else {
                $status = 'created';
                $med = Medicament::create($payload + ['archived' => false]);
            }

            return response()->json([
                'success' => true, 'available' => true, 'resolved' => true,
                'status' => $status,
                'medicament' => [
                    'ID_Medicament' => $med->ID_Medicament,
                    'ref_id'        => $med->ref_id,
                    'name'          => $med->name,
                    'brand'         => $med->brand,
                    'dosage'        => $med->dosage,
                    'composition'   => $med->composition,
                    'price'         => $med->price,
                    'type'          => $med->type,
                    'type_category' => $med->type_category,
                    'laboratory'    => $med->laboratory,
                    'is_favorite'   => (bool) $med->is_favorite,
                    'archived'      => false,
                ],
            ]);
        } catch (\Throwable $e) {
            Log::error('adopt error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => "Erreur lors de l'ajout au catalogue"], 500);
        }
    }

    /**
     * Identifie un produit de la base nationale à partir de ce que l'interface
     * connaît : son id, son code EAN13 (équivalents officiels CNOPS) ou, en
     * dernier recours, son nom — la forme galénique servant alors à écarter un
     * homonyme d'une autre forme (comprimé vs suppositoire).
     */
    private function resolveReference(array $in): ?int
    {
        if (!empty($in['ref_id'])) {
            $exists = DB::selectOne(
                "SELECT id FROM " . self::SCHEMA . ".medicament WHERE id = ?",
                [(int) $in['ref_id']]
            );
            if ($exists) {
                return (int) $exists->id;
            }
        }

        if (!empty($in['ean13'])) {
            // match_score >= 90 : un rapprochement par nom seul ne doit pas
            // décider de l'identité d'un produit.
            $row = DB::selectOne(
                "SELECT mr.medicament_id
                 FROM " . self::SCHEMA . ".medicament_remboursement mr
                 WHERE mr.ean13 = ? AND mr.match_score >= 90
                 ORDER BY mr.match_score DESC
                 LIMIT 1",
                [trim($in['ean13'])]
            );
            if ($row) {
                return (int) $row->medicament_id;
            }
        }

        $name = trim((string) ($in['name'] ?? ''));
        if ($name === '') {
            return null;
        }

        $exact = DB::selectOne(
            "SELECT id FROM " . self::SCHEMA . ".medicament WHERE LOWER(name) = LOWER(?) LIMIT 1",
            [$name]
        );
        if ($exact) {
            return (int) $exact->id;
        }

        // Les équivalents officiels CNOPS sont nommés sans leur forme
        // (« ANDOL 1000 MG ») et parfois sans leur dosage (« ANDOL ») : on
        // complète par préfixe, en filtrant sur la forme galénique.
        $candidates = DB::select(
            "SELECT id, name, dosage, form FROM " . self::SCHEMA . ".medicament
             WHERE name ILIKE ?
             ORDER BY length(name)
             LIMIT 20",
            [$name . '%']
        );
        if (!$candidates) {
            return null;
        }

        $forme = $this->norm($in['forme'] ?? null);
        if ($forme !== '') {
            $sameForm = array_values(array_filter($candidates, fn ($c) => $this->norm($c->form) === $forme));
            if ($sameForm) {
                $candidates = $sameForm;
            }
        }

        // Le dosage lève l'ambiguïté quand le nom n'en porte pas (« ANDOL »
        // existe en 500 et en 1000 mg). Les listes CNOPS écrivent « 1 G » là où
        // le catalogue écrit « 1000 MG », d'où la normalisation en mg.
        $dose = $this->normDose($in['dosage'] ?? null);
        if ($dose !== '') {
            $sameDose = array_values(array_filter(
                $candidates,
                fn ($c) => $this->normDose($c->dosage) === $dose
            ));
            if ($sameDose) {
                return (int) $sameDose[0]->id;
            }
        }

        // Plusieurs dosages possibles pour ce nom : impossible de choisir sans
        // risquer de prescrire une autre force. On refuse plutôt que de
        // deviner — l'appelant inscrira le produit « hors liste ».
        $dosages = array_unique(array_map(fn ($c) => $this->normDose($c->dosage), $candidates));
        if (count($dosages) > 1) {
            return null;
        }

        return (int) $candidates[0]->id;
    }

    /** Dosage comparable : « 1 G » et « 1000 MG » désignent la même force. */
    private function normDose(?string $v): string
    {
        $v = $this->norm($v);
        if (preg_match('/^([0-9]+(?:[.,][0-9]+)?)\s*g$/', $v, $m)) {
            $mg = (float) str_replace(',', '.', $m[1]) * 1000;

            return rtrim(rtrim(number_format($mg, 3, '.', ''), '0'), '.') . ' mg';
        }

        return $v;
    }

    /** Minuscules sans accents ni espaces superflus, pour comparer deux libellés. */
    private function norm(?string $v): string
    {
        $v = mb_strtolower(trim((string) $v));
        $v = strtr($v, [
            'à' => 'a', 'â' => 'a', 'ä' => 'a', 'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
            'î' => 'i', 'ï' => 'i', 'ô' => 'o', 'ö' => 'o', 'ù' => 'u', 'û' => 'u', 'ü' => 'u',
            'ç' => 'c',
        ]);

        return preg_replace('/\s+/', ' ', $v);
    }

    /**
     * POST /api/medicaments/reference/import  { ref_ids: [] }
     * Copies products from the national base into the practice catalogue.
     * Re-importing an already linked product refreshes its prices instead of
     * creating a duplicate.
     */
    public function import(Request $request)
    {
        if (!$this->available()) {
            return response()->json(['success' => false, 'message' => 'Base de référence non installée'], 400);
        }
        $validated = $request->validate([
            'ref_ids' => 'required|array|min:1|max:500',
            'ref_ids.*' => 'integer',
        ]);

        $rows = DB::select(
            "SELECT m.id, m.name, m.brand, m.dosage, m.composition, m.form, m.presentation,
                    m.ppv, m.prix_hospitalier, m.atc_code, m.statut,
                    l.name AS laboratoire, tc.name AS classe
             FROM " . self::SCHEMA . ".medicament m
             LEFT JOIN " . self::SCHEMA . ".laboratory l ON l.id = m.laboratory_id
             LEFT JOIN " . self::SCHEMA . ".therapeutic_class tc ON tc.id = m.therapeutic_class_id
             WHERE m.id = ANY(?)",
            ['{' . implode(',', array_map('intval', $validated['ref_ids'])) . '}']
        );

        $created = $updated = 0;
        foreach ($rows as $r) {
            $med = Medicament::where('ref_id', $r->id)->first();
            $payload = [
                'ref_id' => $r->id,
                'name' => $r->name,
                'brand' => $r->brand,
                'dosage' => $r->dosage,
                'composition' => $r->composition,
                'price' => $r->ppv ?? 0,
                'prix_hospitalier' => $r->prix_hospitalier,
                'Classe_thérapeutique' => $r->classe,
                'Code_ATCv' => $r->atc_code,
                'laboratory' => $r->laboratoire,
                'type' => $r->form,
                'statut' => $r->statut,
                'archived' => false,
            ];
            if ($med) {
                $med->update($payload);
                $updated++;
            } else {
                Medicament::create($payload);
                $created++;
            }
        }

        return response()->json([
            'success' => true,
            'created' => $created,
            'updated' => $updated,
            'message' => "{$created} ajouté(s), {$updated} mis à jour",
        ]);
    }
}

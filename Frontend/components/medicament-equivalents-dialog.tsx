"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  apiClient,
  type EquivalentCatalogue,
  type EquivalentOfficiel,
  type EquivalentSource,
} from "@/lib/api"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { ArrowLeftRight, BadgePercent, Loader2, PiggyBank, TriangleAlert } from "lucide-react"

/**
 * « Équivalents » d'un médicament prescrit : groupe de substitution officiel
 * CNOPS, produits substituables (même DCI + dosage + forme) et le reste de la
 * même DCI, avec le prix public de chacun et **l'écart de prix** par rapport
 * au produit prescrit, pour que le médecin voie d'un coup d'œil ce qui coûte
 * moins cher au patient.
 *
 * L'écart en dirhams ne vient que du serveur, qui ne le calcule qu'à
 * conditionnement identique : comparer une boîte de 8 à une boîte de 30
 * donnerait une fausse économie. Quand les boîtes diffèrent, seul l'écart en
 * pourcentage (calculé sur le prix unitaire) est affiché.
 */

type Row = {
  key: string
  nom: string
  /** Identification du produit dans la base nationale, pour l'ajout au catalogue. */
  refId: number | null
  ean13: string | null
  forme: string | null
  dose: string | null
  sub: string
  isPrinceps: boolean
  ppv: number | null
  economie: number | null
  economiePct: number | null
  comparable: boolean
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null
  const n = Number(v)
  return Number.isNaN(n) ? null : n
}

/** Ce qu'il faut transmettre à la page pour identifier le produit choisi. */
const pick = (r: Row) => ({
  name: r.nom,
  refId: r.refId,
  ean13: r.ean13,
  forme: r.forme,
  dosage: r.dose,
})

const dh = (v: number | null) =>
  v === null ? "—" : v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " DH"

export default function MedicamentEquivalentsDialog({
  medicamentId,
  medicamentName,
  open,
  onOpenChange,
  onReplace,
}: {
  medicamentId: number | null
  medicamentName: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Proposé sur chaque ligne quand la page sait remplacer la ligne d'ordonnance. */
  onReplace?: (choice: {
    name: string
    refId: number | null
    ean13: string | null
    forme: string | null
    dosage: string | null
  }) => void
}) {
  const [loading, setLoading] = useState(true)
  const [available, setAvailable] = useState(true)
  const [matched, setMatched] = useState(true)
  const [source, setSource] = useState<EquivalentSource | null>(null)
  const [officiels, setOfficiels] = useState<EquivalentOfficiel[]>([])
  const [substituables, setSubstituables] = useState<EquivalentCatalogue[]>([])
  const [memeDci, setMemeDci] = useState<EquivalentCatalogue[]>([])
  const [tab, setTab] = useState<"officiels" | "substituables" | "dci">("officiels")

  const load = useCallback(async () => {
    if (!medicamentId) return
    setLoading(true)
    try {
      const equ = await apiClient.getMedicamentEquivalents(medicamentId)
      setAvailable(equ.available !== false)
      setMatched(equ.matched !== false)
      setSource(equ.source)
      setOfficiels(equ.officiels || [])
      setSubstituables(equ.substituables || [])
      setMemeDci(equ.meme_dci || [])
      setTab(equ.officiels?.length ? "officiels" : equ.substituables?.length ? "substituables" : "dci")
    } catch {
      setAvailable(false)
    } finally {
      setLoading(false)
    }
  }, [medicamentId])

  useEffect(() => {
    if (open) load()
  }, [open, load])

  const sourcePpv = num(source?.ppv)

  const rows = useMemo<Record<"officiels" | "substituables" | "dci", Row[]>>(() => {
    const byPrice = (a: Row, b: Row) =>
      (a.ppv ?? Number.POSITIVE_INFINITY) - (b.ppv ?? Number.POSITIVE_INFINITY)

    return {
      officiels: officiels
        .map((e, i) => ({
          key: `off-${e.ean13}-${i}`,
          nom: e.nom,
          refId: null,
          ean13: e.ean13,
          forme: e.forme,
          dose: e.dosage,
          sub: [e.dosage, e.forme].filter(Boolean).join(" · "),
          isPrinceps: e.type === "P",
          ppv: num(e.ppv),
          economie: num(e.economie),
          economiePct: num(e.economie_pct),
          comparable: true,
        }))
        .sort(byPrice),
      substituables: substituables
        .map((e) => ({
          key: `sub-${e.id}`,
          nom: e.nom,
          refId: e.id,
          ean13: null,
          forme: e.forme,
          dose: e.dosage,
          sub: [e.laboratoire, e.presentation].filter(Boolean).join(" · "),
          isPrinceps: e.is_princeps === 1,
          ppv: num(e.ppv),
          economie: num(e.economie),
          economiePct: num(e.economie_pct),
          comparable: true,
        }))
        .sort(byPrice),
      dci: memeDci
        .map((e) => ({
          key: `dci-${e.id}`,
          nom: e.nom,
          refId: e.id,
          ean13: null,
          forme: e.forme,
          dose: e.dosage,
          sub: [e.dosage, e.forme, e.laboratoire].filter(Boolean).join(" · "),
          isPrinceps: e.is_princeps === 1,
          ppv: num(e.ppv),
          economie: num(e.economie),
          economiePct: num(e.economie_pct),
          // dosage ou forme différents : l'écart de prix ne veut rien dire
          comparable: num(e.economie) !== null || num(e.economie_pct) !== null,
        }))
        .sort(byPrice),
    }
  }, [officiels, substituables, memeDci])

  /** La meilleure offre, cherchée seulement parmi les vrais substituts. */
  const best = useMemo(() => {
    const candidates = [...rows.officiels, ...rows.substituables].filter(
      (r) => r.ppv !== null && (sourcePpv === null || r.ppv < sourcePpv),
    )
    if (!candidates.length) return null
    return candidates.reduce((a, b) => ((b.ppv ?? 0) < (a.ppv ?? 0) ? b : a))
  }, [rows, sourcePpv])

  const counts = {
    officiels: rows.officiels.length,
    substituables: rows.substituables.length,
    dci: rows.dci.length,
  }
  const total = counts.officiels + counts.substituables + counts.dci

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <ArrowLeftRight className="h-4 w-4 text-indigo-600" />
            Équivalents — {source?.nom || medicamentName}
          </DialogTitle>
          {/* Radix exige une description (ou aria-describedby) sur DialogContent,
              sinon il avertit en console et le lecteur d'écran n'annonce que le titre. */}
          <DialogDescription className="text-xs">
            Produits interchangeables issus de la base nationale et des listes CNSS / CNOPS,
            classés du moins cher au plus cher.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 py-10 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Consultation de la base nationale et des listes CNSS / CNOPS…
          </div>
        ) : !available ? (
          <p className="flex items-start gap-2 rounded-xl border border-dashed border-gray-200 p-4 text-sm text-gray-600">
            <TriangleAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-500" />
            La base de référence nationale n'est pas installée sur ce poste : les équivalents et les
            prix publics ne peuvent pas être affichés.
          </p>
        ) : !matched ? (
          <p className="flex items-start gap-2 rounded-xl border border-dashed border-gray-200 p-4 text-sm text-gray-600">
            <TriangleAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-500" />
            Ce produit n'est pas rattaché à la base nationale — aucun équivalent ne peut être proposé
            avec certitude.
          </p>
        ) : (
          <div className="space-y-4">
            {/* ── Le produit prescrit : la référence de prix ───────────── */}
            <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-gray-900">Produit prescrit</span>
                <span className="font-mono text-sm font-semibold tabular-nums text-gray-900">
                  {dh(sourcePpv)}
                </span>
              </div>
              <p className="mt-1 text-[12px] text-gray-600">
                {[source?.dosage, source?.forme, source?.presentation, source?.laboratoire]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </p>
              {source?.composition && (
                <p className="mt-1.5 text-[12px] text-gray-600">
                  <span className="font-medium text-gray-500">DCI / matière première : </span>
                  {source.composition}
                </p>
              )}
            </div>

            {/* ── La meilleure économie, mise en avant ─────────────────── */}
            {best && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
                <div className="flex items-start gap-2">
                  <PiggyBank className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                      Le moins cher
                    </p>
                    <p className="truncate text-sm font-semibold text-gray-900">{best.nom}</p>
                    <p className="mt-0.5 text-[12.5px] text-emerald-800">
                      {dh(best.ppv)}
                      {best.economie !== null && best.economie > 0 && (
                        <> — soit {dh(best.economie)} de moins pour le patient</>
                      )}
                      {best.economie === null && best.economiePct !== null && best.economiePct > 0 && (
                        <> — environ {best.economiePct.toFixed(1)} % de moins au prix unitaire</>
                      )}
                    </p>
                  </div>
                  {onReplace && (
                    <Button
                      size="sm"
                      className="h-8 flex-shrink-0 bg-emerald-600 text-xs hover:bg-emerald-700"
                      onClick={() => {
                        onReplace(pick(best))
                        onOpenChange(false)
                      }}
                    >
                      Remplacer
                    </Button>
                  )}
                </div>
              </div>
            )}

            {total === 0 ? (
              <p className="rounded-xl border border-dashed border-gray-200 p-4 text-sm text-gray-600">
                Aucun équivalent recensé pour ce produit.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ["officiels", "Groupe officiel", counts.officiels],
                      ["substituables", "Substituables", counts.substituables],
                      ["dci", "Même DCI", counts.dci],
                    ] as const
                  ).map(([key, label, n]) =>
                    n === 0 ? null : (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setTab(key)}
                        className={`rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                          tab === key
                            ? "bg-gray-900 text-white"
                            : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                        }`}
                      >
                        {label} <span className="font-mono opacity-70">{n}</span>
                      </button>
                    ),
                  )}
                  <span className="ml-auto flex items-center gap-1 text-[11px] text-gray-400">
                    <BadgePercent className="h-3 w-3" />
                    prix public (PPV), classés du moins cher au plus cher
                  </span>
                </div>

                {tab === "officiels" && (
                  <p className="text-[11.5px] text-gray-500">
                    Groupe de substitution officiel CNOPS — base opposable pour la substitution en
                    officine.
                  </p>
                )}
                {tab === "dci" && (
                  <p className="text-[11.5px] text-gray-500">
                    Même molécule, mais dosage ou forme pouvant différer : l'écart de prix n'est
                    chiffré que lorsque le conditionnement est identique.
                  </p>
                )}

                <div className="max-h-80 overflow-y-auto rounded-xl border border-gray-200">
                  <table className="w-full text-[12.5px]">
                    <tbody>
                      {rows[tab].map((r) => (
                        <tr key={r.key} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-gray-900">{r.nom}</span>
                              <span
                                className={`rounded px-1.5 py-[1px] text-[10px] font-semibold ${
                                  r.isPrinceps
                                    ? "bg-gray-100 text-gray-600"
                                    : "bg-emerald-50 text-emerald-700"
                                }`}
                              >
                                {r.isPrinceps ? "Princeps" : "Générique"}
                              </span>
                              {best && r.nom === best.nom && (
                                <span className="rounded bg-emerald-600 px-1.5 py-[1px] text-[10px] font-semibold text-white">
                                  moins cher
                                </span>
                              )}
                            </div>
                            {r.sub && <div className="mt-0.5 text-[11px] text-gray-500">{r.sub}</div>}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-gray-700">
                            {dh(r.ppv)}
                          </td>
                          <td className="w-28 whitespace-nowrap px-3 py-2 text-right">
                            <PriceDelta row={r} sourcePpv={sourcePpv} />
                          </td>
                          {onReplace && (
                            <td className="w-24 px-2 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  onReplace(pick(r))
                                  onOpenChange(false)
                                }}
                                className="rounded-md border border-gray-200 px-2 py-1 text-[11px] font-medium text-gray-600 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                              >
                                Remplacer
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** « −3,80 DH », « −27,7 % » ou « +2,10 DH » selon ce qui est comparable. */
function PriceDelta({ row, sourcePpv }: { row: Row; sourcePpv: number | null }) {
  if (!row.comparable) {
    return <span className="text-[11px] text-gray-400">dosage différent</span>
  }
  const eco = row.economie
  const pct = row.economiePct

  if (eco !== null && eco !== 0) {
    const cheaper = eco > 0
    return (
      <span
        className={`rounded-md px-1.5 py-[2px] text-[11px] font-semibold ${
          cheaper ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
        }`}
        title={cheaper ? "Moins cher que le produit prescrit" : "Plus cher que le produit prescrit"}
      >
        {cheaper ? "−" : "+"}
        {Math.abs(eco).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DH
        {pct !== null && pct !== 0 ? ` · ${cheaper ? "−" : "+"}${Math.abs(pct).toFixed(1)} %` : ""}
      </span>
    )
  }
  if (pct !== null && pct !== 0) {
    const cheaper = pct > 0
    return (
      <span
        className={`rounded-md px-1.5 py-[2px] text-[11px] font-semibold ${
          cheaper ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
        }`}
        title="Écart calculé sur le prix unitaire (conditionnements différents)"
      >
        {cheaper ? "−" : "+"}
        {Math.abs(pct).toFixed(1)} % / unité
      </span>
    )
  }
  if (row.ppv !== null && sourcePpv !== null && row.ppv === sourcePpv) {
    return <span className="text-[11px] text-gray-400">même prix</span>
  }
  return null
}

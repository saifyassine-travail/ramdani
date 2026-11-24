"use client"

import { forwardRef, useImperativeHandle, type ReactNode } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Spinner } from "@/components/spinner"
import { Skeleton } from "@/components/skeleton"
import { useToast } from "@/hooks/use-toast"
import { usePatientSummary } from "@/hooks/use-patient-summary"
import { formatGlobalDate } from "@/lib/format-date"
import {
  Sparkles,
  RefreshCw,
  AlertTriangle,
  Info,
  CalendarClock,
  Stethoscope,
  ClipboardList,
  Pill,
  ShieldAlert,
  Activity,
  TrendingUp,
  FlaskConical,
  History,
} from "lucide-react"

interface PatientSummaryCardProps {
  patientId: number
}

// Permet à la page patient de déclencher la génération depuis ailleurs
// (bouton « Résumé IA » de la carte Actions rapides) sans dupliquer l'état :
// la carte reste la seule propriétaire du hook usePatientSummary.
export interface PatientSummaryCardHandle {
  /** Génère le résumé ; ne régénère pas si un résumé existe déjà. */
  generate: () => void
  /** true dès qu'un résumé complet est affiché. */
  hasSummary: () => boolean
}

// A titled bulleted list — rendered only when it has items.
function ListSection({ icon, title, items }: { icon: ReactNode; title: string; items?: string[] }) {
  if (!items || items.length === 0) return null
  return (
    <div>
      <p className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
        {icon}
        {title}
      </p>
      <ul className="space-y-1">
        {items.map((item, i) => (
          <li key={i} className="text-sm text-gray-700 flex gap-2">
            <span className="text-violet-400">•</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// A titled row of badges — rendered only when it has items.
function BadgeSection({
  icon,
  title,
  items,
  className,
}: {
  icon: ReactNode
  title: string
  items?: string[]
  className?: string
}) {
  if (!items || items.length === 0) return null
  return (
    <div>
      <p className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
        {icon}
        {title}
      </p>
      <div className="flex flex-wrap gap-2">
        {items.map((item, i) => (
          <Badge key={i} variant="secondary" className={className}>
            {item}
          </Badge>
        ))}
      </div>
    </div>
  )
}

const PatientSummaryCard = forwardRef<PatientSummaryCardHandle, PatientSummaryCardProps>(
  function PatientSummaryCard({ patientId }, ref) {
  const { summary, loading, generating, error, generate } = usePatientSummary(patientId)
  const { toast } = useToast()

  const handleGenerate = async (force: boolean) => {
    const result = await generate(force)
    if (result.success) {
      toast({ title: "Succès", description: force ? "Résumé régénéré." : "Résumé généré." })
    } else {
      toast({ title: "Erreur", description: result.message, variant: "destructive" })
    }
  }

  const hasCompletedSummary = summary?.status === "completed" && !!summary.summary
  const s = summary?.summary

  useImperativeHandle(ref, () => ({
    generate: () => {
      if (generating || loading || hasCompletedSummary) return
      void handleGenerate(false)
    },
    hasSummary: () => hasCompletedSummary,
  }), [generating, loading, hasCompletedSummary])

  return (
    <Card className="shadow-sm hover:shadow-md transition-shadow">
      <CardHeader className="bg-violet-50 border-b flex flex-row items-center justify-between py-3">
        <CardTitle className="flex items-center gap-2 text-lg text-violet-800">
          <Sparkles className="h-5 w-5 text-violet-500" />
          Résumé Intelligent (IA)
        </CardTitle>
        {!loading && (
          <Button
            size="sm"
            onClick={() => handleGenerate(hasCompletedSummary)}
            disabled={generating}
            className="bg-violet-600 hover:bg-violet-700 text-white"
          >
            {generating ? (
              <>
                <Spinner className="mr-1" /> Génération…
              </>
            ) : hasCompletedSummary ? (
              <>
                <RefreshCw className="h-4 w-4 mr-1" /> Régénérer
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 mr-1" /> Générer
              </>
            )}
          </Button>
        )}
      </CardHeader>

      <CardContent className="p-6">
        {/* Initial load of the last persisted summary */}
        {loading && (
          <div className="space-y-3">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        )}

        {/* Error (load or generation) */}
        {!loading && error && (
          <div className="flex items-start gap-3 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-500 mt-0.5" />
            <div>
              <p className="font-medium">Résumé indisponible</p>
              <p className="mt-1 text-red-700">{error}</p>
            </div>
          </div>
        )}

        {/* Generating, with nothing to show yet */}
        {!loading && !error && generating && !hasCompletedSummary && (
          <div className="flex items-center gap-3 text-sm text-violet-700">
            <Spinner className="text-violet-500" />
            <span>L'IA analyse le dossier du patient… cela peut prendre quelques instants.</span>
          </div>
        )}

        {/* Empty state — no summary yet */}
        {!loading && !error && !generating && !hasCompletedSummary && (
          <div className="text-center py-6">
            <Sparkles className="h-10 w-10 text-violet-300 mx-auto mb-3" />
            <p className="text-sm text-gray-600">
              Aucun résumé n'a encore été généré pour ce patient.
            </p>
            <p className="text-xs text-gray-400 mt-1">
              Cliquez sur « Générer » pour produire une synthèse du dossier assistée par IA.
            </p>
          </div>
        )}

        {/* Completed summary */}
        {!loading && !error && hasCompletedSummary && s && (
          <div className="space-y-5">
            {/* Overview */}
            <p className="text-sm text-gray-800 leading-relaxed">{s.overview}</p>

            {/* Allergies — safety-critical, most prominent */}
            {s.allergies?.length > 0 && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3">
                <p className="flex items-center gap-2 text-sm font-semibold text-red-800 mb-2">
                  <ShieldAlert className="h-4 w-4 text-red-500" />
                  Allergies
                </p>
                <div className="flex flex-wrap gap-2">
                  {s.allergies.map((a, i) => (
                    <Badge key={i} className="bg-red-100 text-red-800 border-red-200">
                      {a}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {/* Attention flags */}
            {s.attention_flags?.length > 0 && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                <p className="flex items-center gap-2 text-sm font-medium text-amber-800 mb-2">
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  Points d'attention
                </p>
                <ul className="space-y-1">
                  {s.attention_flags.map((flag, i) => (
                    <li key={i} className="text-sm text-amber-800 flex gap-2">
                      <span className="text-amber-400">•</span>
                      <span>{flag}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <ListSection
              icon={<Activity className="h-4 w-4 text-violet-500" />}
              title="Problèmes actifs"
              items={s.active_problems}
            />

            <BadgeSection
              icon={<Stethoscope className="h-4 w-4 text-violet-500" />}
              title="Pathologies chroniques"
              items={s.chronic_conditions}
              className="bg-violet-100 text-violet-800"
            />

            <BadgeSection
              icon={<AlertTriangle className="h-4 w-4 text-orange-500" />}
              title="Facteurs de risque"
              items={s.risk_factors}
              className="bg-orange-100 text-orange-800"
            />

            {/* Current treatment — dedicated section */}
            {s.current_treatment?.length > 0 && (
              <div className="rounded-md border border-violet-100 bg-violet-50/50 p-3">
                <p className="flex items-center gap-2 text-sm font-medium text-violet-800 mb-2">
                  <Pill className="h-4 w-4 text-violet-500" />
                  Traitement actuel
                </p>
                <ul className="space-y-1">
                  {s.current_treatment.map((t, i) => (
                    <li key={i} className="text-sm text-gray-700 flex gap-2">
                      <span className="text-violet-400">•</span>
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <ListSection
              icon={<TrendingUp className="h-4 w-4 text-emerald-500" />}
              title="Évolutions notables"
              items={s.notable_evolutions}
            />

            <ListSection
              icon={<FlaskConical className="h-4 w-4 text-violet-500" />}
              title="Résultats significatifs"
              items={s.key_findings}
            />

            <ListSection
              icon={<History className="h-4 w-4 text-violet-500" />}
              title="Antécédents / événements résolus"
              items={s.past_history}
            />

            {/* Recommended follow-up */}
            {s.recommended_followup && (
              <div>
                <p className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <ClipboardList className="h-4 w-4 text-violet-500" />
                  Suivi recommandé
                </p>
                <p className="text-sm text-gray-700">{s.recommended_followup}</p>
              </div>
            )}

            {/* Timeline */}
            {s.timeline_highlights?.length > 0 && (
              <div>
                <p className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <CalendarClock className="h-4 w-4 text-violet-500" />
                  Chronologie
                </p>
                <ul className="space-y-2">
                  {s.timeline_highlights.map((item, i) => (
                    <li key={i} className="text-sm text-gray-700 flex gap-3">
                      <span className="font-medium text-violet-700 whitespace-nowrap">
                        {formatGlobalDate(item.date)}
                      </span>
                      <span className="text-gray-400">—</span>
                      <span>{item.event}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Metadata footer */}
            {summary?.meta && (
              <p className="text-xs text-gray-400 pt-1">
                Généré{summary.meta.provider ? ` via ${summary.meta.provider}` : ""}
                {summary.completed_at ? ` le ${formatGlobalDate(summary.completed_at)}` : ""}
                {typeof summary.meta.latency_ms === "number" ? ` · ${summary.meta.latency_ms} ms` : ""}
              </p>
            )}

            {/* Permanent disclaimer (design §2 — always visible) */}
            <div className="flex items-start gap-2 rounded-md bg-gray-50 border border-gray-200 p-3">
              <Info className="h-4 w-4 shrink-0 text-gray-400 mt-0.5" />
              <p className="text-xs text-gray-500 italic">{summary?.disclaimer}</p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
},
)

export default PatientSummaryCard

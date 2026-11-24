"use client"

import type React from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import { ChevronDown, Zap } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

/**
 * Carte « Actions Rapides » qui se déplie au survol.
 *
 * Au repos, la carte ne montre qu'une rangée d'icônes : le médecin pose le
 * curseur dessus et la liste complète se déroule, les lignes arrivant l'une
 * après l'autre (effet d'escalier). Tout est en CSS (hauteur mesurée +
 * opacité + translation), donc aucune dépendance d'animation en plus.
 *
 * Elle reste utilisable sans souris : le bandeau est un vrai bouton
 * (clic / Entrée au clavier, indispensable sur tablette), et la carte reste
 * ouverte tant qu'une action a le focus. `prefers-reduced-motion` coupe les
 * transitions.
 */

export type QuickActionTone = "blue" | "yellow" | "green" | "purple"

export interface QuickAction {
  id: string
  label: string
  icon: React.ReactNode
  onClick: () => void
  disabled?: boolean
  tone: QuickActionTone
}

const TONES: Record<QuickActionTone, { row: string; chip: string; ring: string }> = {
  blue: {
    row: "bg-blue-50 text-blue-600 hover:bg-blue-100",
    chip: "bg-blue-100 text-blue-600",
    ring: "focus-visible:ring-blue-400",
  },
  yellow: {
    row: "bg-yellow-50 text-yellow-600 hover:bg-yellow-100",
    chip: "bg-yellow-100 text-yellow-600",
    ring: "focus-visible:ring-yellow-400",
  },
  green: {
    row: "bg-green-50 text-green-600 hover:bg-green-100",
    chip: "bg-green-100 text-green-600",
    ring: "focus-visible:ring-green-400",
  },
  purple: {
    row: "bg-purple-50 text-purple-600 hover:bg-purple-100",
    chip: "bg-purple-100 text-purple-600",
    ring: "focus-visible:ring-purple-400",
  },
}

interface QuickActionsCardProps {
  actions: QuickAction[]
  title?: string
  /** Texte affiché sous les icônes quand la carte est fermée. */
  hint?: string
}

export default function QuickActionsCard({
  actions,
  title = "Actions Rapides",
  hint = "Survolez pour afficher les actions",
}: QuickActionsCardProps) {
  const [open, setOpen] = useState(false)
  const [listHeight, setListHeight] = useState(0)
  const [previewHeight, setPreviewHeight] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)

  // Les deux zones (rangée d'icônes / liste dépliée) sont toujours montées :
  // on mesure leur hauteur naturelle pour pouvoir animer max-height, qui ne
  // sait pas interpoler depuis `auto`.
  useEffect(() => {
    const measure = () => {
      if (listRef.current) setListHeight(listRef.current.scrollHeight)
      if (previewRef.current) setPreviewHeight(previewRef.current.scrollHeight)
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(measure)
    if (listRef.current) ro.observe(listRef.current)
    if (previewRef.current) ro.observe(previewRef.current)
    return () => ro.disconnect()
  }, [actions.length])

  const handleBlur = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
    // On ne referme que si le focus quitte réellement la carte.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setOpen(false)
    }
  }, [])

  return (
    <Card
      className={`overflow-hidden shadow-sm transition-shadow duration-300 motion-reduce:transition-none ${open ? "shadow-lg" : "hover:shadow-md"}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={handleBlur}
    >
      <CardHeader className="bg-purple-50 border-b p-0">
        <CardTitle>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="quick-actions-list"
            onClick={() => setOpen((v) => !v)}
            className="flex w-full items-center gap-2 px-6 py-4 text-left text-lg text-purple-800 outline-none focus-visible:ring-2 focus-visible:ring-purple-400"
          >
            <Zap
              className={`h-5 w-5 text-purple-500 transition-transform duration-300 motion-reduce:transition-none ${open ? "scale-110 rotate-[-8deg]" : ""}`}
            />
            <span className="flex-1 font-semibold">{title}</span>
            <ChevronDown
              className={`h-4 w-4 text-purple-400 transition-transform duration-300 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
            />
          </button>
        </CardTitle>
      </CardHeader>

      <CardContent className="p-0">
        {/* Aperçu fermé : la rangée d'icônes, qui s'efface en se repliant. */}
        <div
          aria-hidden="true"
          className="overflow-hidden transition-[max-height,opacity] duration-300 ease-out motion-reduce:transition-none"
          style={{ maxHeight: open ? 0 : previewHeight, opacity: open ? 0 : 1 }}
        >
          <div ref={previewRef} className="px-4 py-4">
            <div className="flex items-center justify-center gap-2">
              {actions.map((action, i) => (
                <span
                  key={action.id}
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-transform duration-300 motion-reduce:transition-none ${TONES[action.tone].chip} ${open ? "scale-75" : "scale-100"}`}
                  style={{ transitionDelay: `${i * 40}ms` }}
                >
                  {action.icon}
                </span>
              ))}
            </div>
            <p className="mt-3 text-center text-xs text-gray-400">{hint}</p>
          </div>
        </div>

        {/* Liste dépliée : chaque ligne glisse depuis la droite, en cascade. */}
        <div
          id="quick-actions-list"
          className="overflow-hidden transition-[max-height] duration-300 ease-out motion-reduce:transition-none"
          style={{ maxHeight: open ? listHeight : 0 }}
        >
          <div ref={listRef} className="space-y-3 p-4">
            {actions.map((action, i) => (
              <button
                key={action.id}
                type="button"
                onClick={action.onClick}
                disabled={action.disabled}
                tabIndex={open ? 0 : -1}
                aria-hidden={!open}
                className={`flex w-full items-center justify-between rounded-md px-4 py-2 text-sm font-medium outline-none transition-all duration-300 ease-out motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 ${TONES[action.tone].row} ${TONES[action.tone].ring} ${open ? "translate-x-0 opacity-100" : "pointer-events-none translate-x-4 opacity-0"}`}
                style={{
                  // à l'ouverture les lignes arrivent de haut en bas,
                  // à la fermeture elles repartent dans l'autre sens
                  transitionDelay: open ? `${60 + i * 55}ms` : `${(actions.length - 1 - i) * 30}ms`,
                }}
              >
                <span className="flex items-center gap-2">
                  {action.icon}
                  {action.label}
                </span>
                <span
                  className={`transition-transform duration-300 motion-reduce:transition-none ${open ? "translate-x-0" : "-translate-x-2"}`}
                >
                  →
                </span>
              </button>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

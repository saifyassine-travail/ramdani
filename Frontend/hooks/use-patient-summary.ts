"use client"

import { useState, useEffect, useCallback } from "react"
import { apiClient } from "../lib/api"
import type { PatientSummary } from "../lib/api"

// Turns an HTTP status (+ optional server message) into a short French
// message safe to show a doctor. Prefers the server's own message when it
// is present and already user-facing (the controller returns friendly FR
// text for 422/503 — étape 13); only overrides where Laravel's default is
// unhelpful (429 is "Too Many Attempts." in English).
function messageForStatus(status: number | undefined, serverMessage?: string): string {
  switch (status) {
    case 422:
      return (
        serverMessage ||
        "Le dossier de ce patient ne contient pas encore assez d'informations pour générer un résumé."
      )
    case 429:
      return "Trop de générations en peu de temps. Merci de patienter une minute avant de réessayer."
    case 503:
      return (
        serverMessage ||
        "Le service de résumé IA est temporairement indisponible. Merci de réessayer plus tard."
      )
    case 401:
      return "Votre session a expiré. Veuillez vous reconnecter."
    default:
      return serverMessage || "Une erreur est survenue lors de la génération du résumé."
  }
}

export function usePatientSummary(patientId: number) {
  const [summary, setSummary] = useState<PatientSummary | null>(null)
  // Initial GET of the last persisted summary — fast, no LLM call.
  const [loading, setLoading] = useState(true)
  // The POST generation — slow, triggers the Django/LLM pipeline. Kept
  // separate from `loading` so the generate button has its own spinner
  // and the page doesn't look "stuck loading" while a summary is produced.
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadExisting = useCallback(async () => {
    if (!patientId || Number.isNaN(patientId)) {
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      setError(null)
      const res = await apiClient.getPatientSummary(patientId)

      if (res.success && res.data) {
        setSummary(res.data)
      } else if (res.status === 404) {
        // No summary generated yet — an expected, non-error state.
        setSummary(null)
      } else {
        setError(messageForStatus(res.status, res.message))
      }
    } catch {
      setError("Impossible de charger le résumé existant.")
    } finally {
      setLoading(false)
    }
  }, [patientId])

  const generate = useCallback(
    async (force = false): Promise<{ success: boolean; message?: string }> => {
      try {
        setGenerating(true)
        setError(null)
        const res = await apiClient.generatePatientSummary(patientId, { force })

        if (res.success && res.data) {
          setSummary(res.data)
          return { success: true }
        }
        const message = messageForStatus(res.status, res.message)
        setError(message)
        return { success: false, message }
      } catch {
        const message = "Impossible de contacter le serveur."
        setError(message)
        return { success: false, message }
      } finally {
        setGenerating(false)
      }
    },
    [patientId],
  )

  useEffect(() => {
    loadExisting()
  }, [loadExisting])

  return { summary, loading, generating, error, generate, reload: loadExisting }
}

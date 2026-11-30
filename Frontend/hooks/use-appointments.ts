"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { apiClient, type Appointment } from "../lib/api"

export interface GroupedAppointments {
  scheduled: Appointment[]
  waiting: Appointment[]
  preparing: Appointment[]
  consulting: Appointment[]
  completed: Appointment[]
  canceled: Appointment[]
}

export function useAppointments(selectedDate?: string) {
  const [appointments, setAppointments] = useState<GroupedAppointments>({
    scheduled: [],
    waiting: [],
    preparing: [],
    consulting: [],
    completed: [],
    canceled: [],
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const cacheRef = useRef<Map<string, GroupedAppointments>>(new Map())
  // Latest appointments snapshot, so callbacks can read current state without re-creating
  const appointmentsRef = useRef<GroupedAppointments>(appointments)
  useEffect(() => {
    appointmentsRef.current = appointments
  }, [appointments])

  // The board polls every 5s, so there is almost always a GET in flight. A poll
  // that LEFT before a price/mutuelle/credit write necessarily read the old
  // value, and nothing stopped its reply from landing after the write and
  // putting that old value back on screen — the doctor saw 250 save and revert
  // to 300, then changed it again, which is how a mutuelle toggle could end up
  // flipped back to where it started.
  //
  // writeSeq counts local writes. A fetch records it on departure and throws
  // its own answer away if the count moved while it was away. fetchSeq/appliedSeq
  // do the same for plain overtaking: two polls in flight can resolve in the
  // wrong order, and the older one must not win.
  const writeSeqRef = useRef(0)
  const fetchSeqRef = useRef(0)
  const appliedSeqRef = useRef(0)

  // Call immediately BEFORE sending any write, so every reply already in flight
  // is invalidated — not after, which would leave the gap this fixes.
  const trackWrite = useCallback(() => {
    writeSeqRef.current += 1
    cacheRef.current.clear()
  }, [])

  const mapStatusToKey = (status: string): keyof GroupedAppointments => {
    const statusMap: Record<string, keyof GroupedAppointments> = {
      Programmé: "scheduled",
      "Salle dattente": "waiting",
      "En préparation": "preparing",
      "En consultation": "consulting",
      Terminé: "completed",
      Annulé: "canceled",
    }
    return statusMap[status] || "scheduled"
  }

  const mapKeyToStatus = (key: string): string => {
    const keyMap: Record<string, string> = {
      scheduled: "scheduled",
      waiting: "waiting",
      preparing: "preparing",
      consulting: "consulting",
      completed: "completed",
      canceled: "canceled",
    }
    return keyMap[key] || "scheduled"
  }

  const fetchAppointments = useCallback(async (date?: string, forceRefresh = false) => {
    try {
      const cacheKey = date || "default"
      if (!forceRefresh && cacheRef.current.has(cacheKey)) {
        setAppointments(cacheRef.current.get(cacheKey)!)
        setLoading(false)
        return
      }

      if (!forceRefresh) setLoading(true)
      setError(null)

      const mySeq = ++fetchSeqRef.current
      const writeSeqAtDeparture = writeSeqRef.current

      const response = await apiClient.getAppointments(date, forceRefresh)

      // This answer was read before a local write that has since been sent, so
      // it cannot know about it. Applying it is what put the old price back.
      if (writeSeqRef.current !== writeSeqAtDeparture) return
      // A later fetch already painted the board; this one is stale.
      if (mySeq < appliedSeqRef.current) return

      if (response.success && response.data) {
        const grouped: GroupedAppointments = {
          scheduled: [],
          waiting: [],
          preparing: [],
          consulting: [],
          completed: [],
          canceled: [],
        }

        if (response.data.grouped) {
          Object.entries(response.data.grouped).forEach(([status, appointmentList]) => {
            const statusKey = mapStatusToKey(status)
            grouped[statusKey] = appointmentList.map((appointment) => ({
              ...appointment,
              mutuelle: Boolean(appointment.mutuelle),
            }))
          })
        }

        appliedSeqRef.current = mySeq
        cacheRef.current.set(cacheKey, grouped)
        setAppointments(grouped)
        setLoading(false)
      } else {
        setError(response.message || "Impossible de charger les rendez-vous")
        setLoading(false)
      }
    } catch (err) {
      console.error("Fetch appointments failed:", err)
      setError("Connexion au serveur impossible. Vérifiez que le serveur est démarré.")
      setLoading(false)
    }
  }, [])

  const updateAppointmentStatus = useCallback(
    async (appointmentId: number, newStatus: string) => {
      try {
        setAppointments((prev) => {
          const newAppointments = { ...prev }
          let movedAppointment: Appointment | null = null

          Object.keys(newAppointments).forEach((status) => {
            const statusKey = status as keyof GroupedAppointments
            const index = newAppointments[statusKey].findIndex((app) => app.ID_RV === appointmentId)
            if (index !== -1) {
              movedAppointment = {
                ...newAppointments[statusKey][index],
                status: newStatus,
              }
              newAppointments[statusKey].splice(index, 1)
            }
          })

          if (movedAppointment) {
            const validStatuses: (keyof GroupedAppointments)[] = [
              "scheduled",
              "waiting",
              "preparing",
              "consulting",
              "completed",
              "canceled",
            ]
            const newStatusKey = validStatuses.includes(newStatus as keyof GroupedAppointments)
              ? (newStatus as keyof GroupedAppointments)
              : "scheduled"

            newAppointments[newStatusKey].push(movedAppointment)
          }

          cacheRef.current.clear()
          return newAppointments
        })

        trackWrite()
        const response = await apiClient.updateAppointmentStatus(appointmentId, newStatus)

        if (!response.success) {
          // Revert on error by refetching
          throw new Error(response.message || "Impossible de mettre à jour le statut")
        }

        return { success: true, message: "Statut mis à jour avec succès" }
      } catch (err) {
        console.error("Update appointment status failed:", err)
        const errorMessage = err instanceof Error ? err.message : "Une erreur est survenue"

        // Revert the UI change by refetching the appointments
        await fetchAppointments(selectedDate)

        if (err instanceof TypeError) {
          setError("Connexion au serveur impossible. Vérifiez que le serveur est démarré.")
        }
        return { success: false, message: errorMessage }
      }
    },
    [fetchAppointments, selectedDate, trackWrite],
  )

  const setMutuelleValue = useCallback((appointmentId: number, value: boolean) => {
    setAppointments((prev) => {
      const next = { ...prev }
      Object.keys(next).forEach((status) => {
        const statusKey = status as keyof GroupedAppointments
        const i = next[statusKey].findIndex((app) => app.ID_RV === appointmentId)
        if (i !== -1) {
          next[statusKey] = [...next[statusKey]]
          next[statusKey][i] = { ...next[statusKey][i], mutuelle: value }
        }
      })
      cacheRef.current.clear()
      return next
    })
  }, [])

  const toggleMutuelle = useCallback(
    async (appointmentId: number) => {
      // Optimistic flip so the toggle feels instant
      let previous = false
      Object.values(appointmentsRef.current).some((list: Appointment[]) => {
        const found = list.find((app: Appointment) => app.ID_RV === appointmentId)
        if (found) {
          previous = Boolean(found.mutuelle)
          return true
        }
        return false
      })
      setMutuelleValue(appointmentId, !previous)

      try {
        trackWrite()
        // Explicit value, not a flip: it already knows the target state.
        const response = await apiClient.toggleMutuelle(appointmentId, !previous)
        if (!response.success) throw new Error(response.message || "Impossible de modifier la mutuelle")
        // Align with the server's authoritative value
        setMutuelleValue(appointmentId, Boolean(response.data?.mutuelle))
        return { success: true }
      } catch (err) {
        console.error("Toggle mutuelle failed:", err)
        setMutuelleValue(appointmentId, previous) // revert
        const errorMessage = err instanceof Error ? err.message : "Une erreur est survenue"
        setError(errorMessage)
        return { success: false, message: errorMessage }
      }
    },
    [setMutuelleValue, trackWrite],
  )

  const deleteAppointment = useCallback(async (appointmentId: number) => {
    try {
      trackWrite()
      const response = await apiClient.deleteAppointment(appointmentId)

      if (response.success) {
        setAppointments((prev) => {
          const newAppointments = { ...prev }

          Object.keys(newAppointments).forEach((status) => {
            const statusKey = status as keyof GroupedAppointments
            newAppointments[statusKey] = newAppointments[statusKey].filter((app) => app.ID_RV !== appointmentId)
          })

          cacheRef.current.clear()
          return newAppointments
        })

        return { success: true, message: "Rendez-vous supprimé avec succès" }
      } else {
        return { success: false, message: response.message || "Impossible de supprimer le rendez-vous" }
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Une erreur est survenue"
      console.error("Delete appointment failed:", err)
      return { success: false, message: errorMessage }
    }
  }, [trackWrite])

  // Appointments can be created from places that don't go through this hook
  // (e.g. the "Planifier un autre RV" / "Nouveau RV" dialogs call apiClient
  // directly). Their cacheKey may already hold a stale (possibly empty)
  // result for that date, so wipe the whole cache and refetch what's on
  // screen whenever any appointment is created.
  useEffect(() => {
    const handler = () => {
      cacheRef.current.clear()
      fetchAppointments(selectedDate, true)
    }
    window.addEventListener("appointmentCreated", handler)
    return () => window.removeEventListener("appointmentCreated", handler)
  }, [fetchAppointments, selectedDate])

  useEffect(() => {
    fetchAppointments(selectedDate)

    let intervalId: ReturnType<typeof setInterval> | null = null
    const stop = () => {
      if (intervalId) {
        clearInterval(intervalId)
        intervalId = null
      }
    }
    const start = () => {
      if (intervalId) return
      intervalId = setInterval(() => {
        if (typeof document === "undefined" || document.visibilityState === "visible") {
          fetchAppointments(selectedDate, true)
        }
      }, 5000) // Poll every 5s while the tab is visible
    }
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchAppointments(selectedDate, true) // catch up immediately on focus
        start()
      } else {
        stop() // don't poll in the background
      }
    }

    start()
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility)
    }
    return () => {
      stop()
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility)
      }
    }
  }, [fetchAppointments, selectedDate])

  return {
    appointments,
    loading,
    error,
    refetch: fetchAppointments,
    updateAppointmentStatus,
    toggleMutuelle,
    deleteAppointment,
    // For writes sent from outside this hook (the completed-appointment modal
    // edits payement/credit directly through apiClient). Without it, those
    // writes stay invisible to the guard above and a poll still overwrites them.
    trackWrite,
  }
}

"use client"

import { useEffect, useRef, useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { CheckCircle2, Loader2, CalendarPlus, Wallet } from "lucide-react"
import { apiClient } from "@/lib/api"

interface CompletedAppointmentModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  appointment: any | null
  patientName: string
  onSaved?: (message: string) => void
  onPlanAnother?: () => void
  /** Called just before the first write leaves, so the board can invalidate
   *  any poll reply still in flight (see useAppointments.trackWrite). */
  onBeforeWrite?: () => void
}

export default function CompletedAppointmentModal({
  open,
  onOpenChange,
  appointment,
  patientName,
  onSaved,
  onPlanAnother,
  onBeforeWrite,
}: CompletedAppointmentModalProps) {
  const [payement, setPayement] = useState<string>("")
  const [credit, setCredit] = useState<string>("")
  const [mutuelle, setMutuelle] = useState<boolean>(false)
  const [saving, setSaving] = useState(false)
  const [planning, setPlanning] = useState(false)

  const isFreeConsultation = Boolean(appointment?.is_free_consultation)

  // Seed from the appointment each time the modal opens, keyed on WHICH
  // appointment rather than on the object's identity: the board refreshes every
  // 5s and hands down a new object each time, which re-ran this effect and
  // overwrote the half-typed amount with the stored one mid-edit.
  const seededFor = useRef<number | null>(null)
  const seededMutuelle = useRef<boolean>(false)
  useEffect(() => {
    if (!open || !appointment) {
      if (!open) seededFor.current = null
      return
    }
    if (seededFor.current === appointment.ID_RV) return
    seededFor.current = appointment.ID_RV
    setPayement(appointment.is_free_consultation ? "0" : (appointment.payement != null ? String(appointment.payement) : ""))
    setCredit(appointment.credit != null ? String(appointment.credit) : "")
    setMutuelle(Boolean(appointment.mutuelle))
    seededMutuelle.current = Boolean(appointment.mutuelle)
  }, [open, appointment])

  // Persist whatever changed to payement / credit / mutuelle.
  // Throws on failure so callers can decide whether to continue.
  const persistChanges = async () => {
    if (!appointment) return
    const id = appointment.ID_RV
    const newPayement = Number.parseFloat(payement) || 0
    const newCredit = Number.parseFloat(credit) || 0

    // Tell the board a write is on its way, so a reply already in flight from
    // its 5s poll is discarded instead of restoring the old amount.
    onBeforeWrite?.()

    // Sent unconditionally, no longer compared against `appointment`. That
    // object is a snapshot taken when the modal opened; once the board polled,
    // "unchanged" could mean "identical to a value the doctor never saw", and
    // the write was skipped while the UI claimed it saved. Writing the same
    // number twice is harmless; not writing it is what people reported.
    if (!isFreeConsultation) {
      const res = await apiClient.updatePrice(id, newPayement)
      if (!res.success) throw new Error(res.message || "Prix non enregistré")
    }
    const creditRes = await apiClient.updateCredit(id, newCredit)
    if (!creditRes.success) throw new Error(creditRes.message || "Crédit non enregistré")

    // Sends the explicit value rather than asking for a flip, so re-saving the
    // same state is a no-op instead of an inversion. seededMutuelle is what the
    // switch was actually showing, which is the only state the doctor consented
    // to — not the possibly-newer board object.
    if (mutuelle !== seededMutuelle.current) {
      const mutRes = await apiClient.toggleMutuelle(id, mutuelle)
      if (!mutRes.success) throw new Error(mutRes.message || "Mutuelle non enregistrée")
      seededMutuelle.current = mutuelle
    }
  }

  const handleSave = async () => {
    if (!appointment) return
    setSaving(true)
    try {
      await persistChanges()
      onSaved?.("Rendez-vous mis à jour")
      onOpenChange(false)
    } catch (e) {
      // The server's own reason, not a generic line. A refused price edit says
      // "Accès réservé..." — staff were reading "Erreur lors de la mise à
      // jour", assuming a glitch, and retrying something that could not work.
      // The dialog also STAYS OPEN on failure, so the amount they typed is
      // still there instead of being discarded along with the message.
      onSaved?.(e instanceof Error && e.message ? `Erreur : ${e.message}` : "Erreur lors de la mise à jour")
    } finally {
      setSaving(false)
    }
  }

  // Save the edits first, then hand off to the "plan another appointment" flow,
  // so payement / credit / mutuelle changes aren't lost on the way out.
  const handlePlanAnother = async () => {
    if (!appointment) {
      onPlanAnother?.()
      return
    }
    setPlanning(true)
    try {
      await persistChanges()
    } catch (e) {
      // Reported as: edit the payment, go on to plan the next appointment, come
      // back and the amount is gone. The hand-off used to sit in `finally`, so
      // it ran even when the save had failed — the staff were carried into the
      // next screen with a generic error behind them and no reason to doubt the
      // amount had been recorded. A failed save now keeps this dialog open with
      // the typed amount still in it, and goes nowhere.
      onSaved?.(e instanceof Error && e.message ? `Erreur : ${e.message}` : "Erreur lors de la mise à jour")
      setPlanning(false)
      return
    }
    onSaved?.("Rendez-vous mis à jour")
    setPlanning(false)
    onOpenChange(false)
    onPlanAnother?.()
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && !planning && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-green-700">
            <CheckCircle2 className="h-5 w-5" />
            Rendez-vous terminé
          </DialogTitle>
        </DialogHeader>

        <p className="-mt-1 text-sm text-gray-500">
          <span className="font-semibold text-gray-700">{patientName || "Ce patient"}</span> — modifiez le paiement,
          le crédit et la mutuelle.
        </p>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-sm text-gray-700">
              <Wallet className="h-4 w-4 text-gray-400" />
              Payé (DH)
              {isFreeConsultation && <span className="text-xs font-normal text-gray-400">(consultation gratuite)</span>}
            </Label>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={isFreeConsultation ? 0 : payement}
              onChange={(e) => setPayement(e.target.value)}
              className="focus-visible:ring-green-500 disabled:opacity-60 disabled:cursor-not-allowed"
              placeholder="0"
              disabled={isFreeConsultation}
              title={isFreeConsultation ? "Consultation gratuite — prix non modifiable" : undefined}
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm text-gray-700">Reste / Impayé (DH)</Label>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={credit}
              onChange={(e) => setCredit(e.target.value)}
              className={`focus-visible:ring-green-500 ${(Number.parseFloat(credit) || 0) > 0 ? "text-red-600 font-semibold border-red-300" : ""}`}
              placeholder="0"
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-gray-100 bg-gray-50/60 p-3">
            <Label className="text-sm text-gray-700">Mutuelle</Label>
            <Switch checked={mutuelle} onCheckedChange={setMutuelle} />
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
          {onPlanAnother && (
            <Button
              variant="outline"
              onClick={handlePlanAnother}
              disabled={saving || planning}
              className="gap-2"
            >
              {planning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Enregistrement...
                </>
              ) : (
                <>
                  <CalendarPlus className="h-4 w-4" />
                  Planifier un autre RV
                </>
              )}
            </Button>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving || planning}>
              Annuler
            </Button>
            <Button onClick={handleSave} disabled={saving || planning} className="bg-green-600 hover:bg-green-700 text-white">
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Enregistrement...
                </>
              ) : (
                "Enregistrer"
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { apiClient } from "@/lib/api"
import { useToast } from "@/hooks/use-toast"
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  MessageSquare,
  PauseCircle,
  Save,
  Send,
} from "lucide-react"

/**
 * Settings -> Rappels WhatsApp.
 *
 * The one thing this screen has to be honest about: the wording is not sent
 * as typed. Outside a 24-hour window since the patient last wrote to the
 * clinic, Meta delivers only templates it has reviewed and approved — so
 * editing the text here produces a *draft*, which has to be submitted and
 * approved before a single patient sees it. Every status label below exists
 * to make that unmistakable, because the alternative is a doctor who thinks
 * she changed the message and a patient who keeps getting the old one.
 */

type ReminderSettings = {
  enabled: boolean
  send_hour: number
  send_minute: number
  days_before: number
  same_day_reminder: boolean
  appointment_types: "all" | "Consultation" | "Control"
  message: string | null
  template_name: string
  template_lang: string
  template_status: string
  template_status_detail: string | null
  template_status_checked_at: string | null
  template_submitted_at: string | null
}

type LiveState = {
  scheduler_running?: boolean
  scheduler_disabled_by_env?: boolean
  credentials_configured?: boolean
  template?: { status?: string; found?: boolean | null; body_text?: string; rejected_reason?: string | null; error?: string | null }
  last_reminder_sent_at?: string | null
  sent_total?: number
}

const TYPE_LABELS: Record<string, string> = {
  all: "Consultations et contrôles",
  Consultation: "Consultations uniquement",
  Control: "Contrôles uniquement",
}

/** The example values Meta itself is given, so the preview matches review. */
const SAMPLE_NAME = "Fatima"
const SAMPLE_DATE = "13/09/2026"

function renderPreview(message: string): string {
  return (message || "")
    .replace(/\{\{1\}\}/g, SAMPLE_NAME)
    .replace(/\{\{2\}\}/g, SAMPLE_DATE)
}

export default function WhatsappReminderSettings({ canEdit }: { canEdit: boolean }) {
  const { toast } = useToast()
  const [settings, setSettings] = useState<ReminderSettings | null>(null)
  const [live, setLive] = useState<LiveState | null>(null)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [preview, setPreview] = useState<any>(null)
  const [previewing, setPreviewing] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const res = await apiClient.getWhatsappReminder()
    if (res.success && (res.data as any)?.settings) {
      const d = res.data as any
      setSettings(d.settings)
      setLive(d.live ?? null)
      setLiveError(d.live_error ?? null)
    } else {
      toast({
        title: "Erreur",
        description: res.message || "Impossible de charger les réglages de rappel",
        variant: "destructive",
      })
    }
    setLoading(false)
  }, [toast])

  useEffect(() => {
    load()
  }, [load])

  const set = <K extends keyof ReminderSettings>(key: K, value: ReminderSettings[K]) =>
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev))

  const metaStatus = (live?.template?.status || "").toUpperCase()
  const approvedText = live?.template?.body_text || ""

  // The wording differs from the one Meta approved, so what patients receive
  // is still the old text however convincing the box above looks.
  const unsubmittedChange = useMemo(() => {
    if (!settings?.message || !approvedText) return false
    return settings.message.trim() !== approvedText.trim()
  }, [settings?.message, approvedText])

  /**
   * One sentence for the whole chain. Reminders only go out when the clinic's
   * switch is on, the poller is running, the credentials exist and the
   * template is approved — so the worst link is the one worth showing.
   */
  const overall = useMemo(() => {
    if (!settings) return null
    if (live?.credentials_configured === false)
      return { tone: "error" as const, label: "Non configuré", detail: "Les identifiants WhatsApp ne sont pas renseignés sur le serveur." }
    if (metaStatus === "PENDING")
      return { tone: "pending" as const, label: "En attente de validation", detail: "WhatsApp examine le message. Aucun rappel n'est envoyé tant qu'il n'est pas validé." }
    if (metaStatus === "REJECTED" || metaStatus === "DISABLED" || metaStatus === "PAUSED")
      return { tone: "error" as const, label: "Refusé par WhatsApp", detail: live?.template?.rejected_reason || "Modifiez le message puis soumettez-le à nouveau." }
    if (metaStatus === "NOT_FOUND")
      return { tone: "error" as const, label: "Message non soumis", detail: "Ce modèle n'existe pas encore chez WhatsApp. Soumettez-le pour validation." }
    if (!settings.enabled)
      return { tone: "paused" as const, label: "Validé, mais désactivé", detail: "Le message est validé par WhatsApp ; les rappels sont arrêtés ici." }
    if (live?.scheduler_disabled_by_env)
      return { tone: "paused" as const, label: "Suspendu sur le serveur", detail: "Le planificateur est coupé côté serveur (WHATSAPP_REMINDER_DISABLE_SCHEDULER)." }
    if (metaStatus === "APPROVED")
      return { tone: "ok" as const, label: "Validé — envoi actif", detail: "Les rappels partent automatiquement à l'heure indiquée." }
    return { tone: "pending" as const, label: "État inconnu", detail: live?.template?.error || "Impossible de vérifier l'état auprès de WhatsApp." }
  }, [settings, live, metaStatus])

  const save = async () => {
    if (!settings) return
    setSaving(true)
    const res = await apiClient.updateWhatsappReminder({
      enabled: settings.enabled,
      send_hour: settings.send_hour,
      send_minute: settings.send_minute,
      days_before: settings.days_before,
      same_day_reminder: settings.same_day_reminder,
      appointment_types: settings.appointment_types,
      message: settings.message,
      template_name: settings.template_name,
      template_lang: settings.template_lang,
    })
    setSaving(false)
    if (res.success) {
      toast({ title: "Enregistré", description: "Réglages de rappel mis à jour" })
      load()
    } else {
      toast({ title: "Erreur", description: res.message || "Échec de l'enregistrement", variant: "destructive" })
    }
  }

  const submit = async () => {
    setConfirmOpen(false)
    setSubmitting(true)
    const res = await apiClient.submitWhatsappTemplate()
    setSubmitting(false)
    if (res.success) {
      toast({
        title: "Soumis à WhatsApp",
        description: "La validation prend généralement quelques minutes à quelques heures.",
      })
      load()
    } else {
      toast({ title: "Soumission refusée", description: res.message || "WhatsApp a refusé la soumission", variant: "destructive" })
    }
  }

  const runPreview = async () => {
    setPreviewing(true)
    const res = await apiClient.previewWhatsappReminder()
    setPreviewing(false)
    if (res.success) setPreview((res.data as any)?.preview ?? null)
    else toast({ title: "Erreur", description: res.message || "Aperçu indisponible", variant: "destructive" })
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-10 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Chargement des réglages de rappel…
        </CardContent>
      </Card>
    )
  }

  if (!settings) return null

  const toneClasses: Record<string, string> = {
    ok: "border-emerald-200 bg-emerald-50 text-emerald-900",
    pending: "border-amber-200 bg-amber-50 text-amber-900",
    paused: "border-slate-200 bg-slate-50 text-slate-800",
    error: "border-red-200 bg-red-50 text-red-900",
  }
  const ToneIcon =
    overall?.tone === "ok" ? CheckCircle2 : overall?.tone === "paused" ? PauseCircle : AlertCircle

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-emerald-600" />
          Rappels WhatsApp
        </CardTitle>
        <CardDescription>
          Message envoyé automatiquement aux patients avant leur rendez-vous.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* The whole chain in one line, so "on" can never be read as "sending". */}
        {overall && (
          <div className={`flex items-start gap-3 rounded-xl border p-4 ${toneClasses[overall.tone]}`}>
            <ToneIcon className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">{overall.label}</p>
              <p className="text-sm opacity-90">{overall.detail}</p>
              {typeof live?.sent_total === "number" && (
                <p className="text-xs opacity-75">
                  {live.sent_total} rappels envoyés au total
                  {live.last_reminder_sent_at
                    ? ` — dernier le ${new Date(live.last_reminder_sent_at).toLocaleString("fr-FR")}`
                    : ""}
                </p>
              )}
            </div>
          </div>
        )}

        {liveError && (
          <p className="text-sm text-amber-700">
            État en direct indisponible ({liveError}) — les valeurs ci-dessous sont celles enregistrées.
          </p>
        )}

        {/* Activation */}
        <div className="flex items-center justify-between rounded-xl border border-gray-100 bg-gray-50/60 p-4">
          <div>
            <Label>Activer les rappels automatiques</Label>
            <p className="text-sm text-gray-500">
              Désactivé, aucun rappel ne part, même si le message est validé.
            </p>
          </div>
          <Switch
            checked={settings.enabled}
            disabled={!canEdit}
            onCheckedChange={(checked) => set("enabled", checked)}
          />
        </div>

        {/* Message */}
        <div className="space-y-2">
          <Label htmlFor="reminder-message">Message du rappel</Label>
          <Textarea
            id="reminder-message"
            rows={5}
            maxLength={1024}
            disabled={!canEdit}
            value={settings.message ?? ""}
            onChange={(e) => set("message", e.target.value)}
            placeholder="Bonjour {{1}}, votre rendez-vous est prévu le {{2}}…"
          />
          <p className="text-sm text-gray-500">
            Utilisez <code className="rounded bg-gray-100 px-1">{"{{1}}"}</code> pour le prénom du
            patient et <code className="rounded bg-gray-100 px-1">{"{{2}}"}</code> pour la date du
            rendez-vous.
          </p>

          {/* What the patient sees, with Meta's own example values. */}
          <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-emerald-800">
              Aperçu pour le patient
            </p>
            <p className="whitespace-pre-wrap text-sm text-gray-800">
              {renderPreview(settings.message ?? "") || "—"}
            </p>
          </div>

          {/* The honest part: a saved message is not a sent message. */}
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-medium">WhatsApp doit valider ce message avant tout envoi.</p>
            <p className="mt-1 opacity-90">
              Les rappels partent en dehors de toute conversation ouverte : WhatsApp n'autorise
              alors que des messages pré-validés. Enregistrer le texte ne suffit pas — il faut le
              soumettre, puis attendre la validation. Tant qu'elle n'est pas accordée, les patients
              continuent de recevoir l'ancien message.
            </p>
            {unsubmittedChange && (
              <p className="mt-2 font-medium">
                Le texte ci-dessus diffère de celui validé par WhatsApp : il n'est pas encore
                utilisé.
              </p>
            )}
          </div>

          {approvedText && (
            <details className="rounded-xl border border-gray-200 bg-white p-3">
              <summary className="cursor-pointer text-sm font-medium text-gray-700">
                Message actuellement validé et envoyé
              </summary>
              <p className="mt-2 whitespace-pre-wrap text-sm text-gray-600">{approvedText}</p>
            </details>
          )}

          {canEdit && (
            <Button
              variant="outline"
              onClick={() => setConfirmOpen(true)}
              disabled={submitting || !settings.message?.trim()}
            >
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Soumettre le message à WhatsApp
            </Button>
          )}
        </div>

        {/* When */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-gray-400" />
              Heure d'envoi
            </Label>
            <div className="flex items-center gap-2">
              <Select
                value={String(settings.send_hour)}
                disabled={!canEdit}
                onValueChange={(v) => set("send_hour", Number(v))}
              >
                <SelectTrigger className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 24 }, (_, h) => (
                    <SelectItem key={h} value={String(h)}>
                      {String(h).padStart(2, "0")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-gray-400">:</span>
              <Select
                value={String(settings.send_minute)}
                disabled={!canEdit}
                onValueChange={(v) => set("send_minute", Number(v))}
              >
                <SelectTrigger className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((m) => (
                    <SelectItem key={m} value={String(m)}>
                      {String(m).padStart(2, "0")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-sm text-gray-500">Heure locale du cabinet (Africa/Casablanca).</p>
          </div>

          <div className="space-y-2">
            <Label>Combien de jours avant</Label>
            <Select
              value={String(settings.days_before)}
              disabled={!canEdit}
              onValueChange={(v) => set("days_before", Number(v))}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">Aucun rappel à l'avance</SelectItem>
                <SelectItem value="1">La veille (1 jour avant)</SelectItem>
                <SelectItem value="2">2 jours avant</SelectItem>
                <SelectItem value="3">3 jours avant</SelectItem>
                <SelectItem value="7">1 semaine avant</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-gray-100 bg-gray-50/60 p-4">
          <div>
            <Label>Rappel le jour même</Label>
            <p className="text-sm text-gray-500">
              Un second rappel le matin du rendez-vous, en plus du rappel à l'avance.
            </p>
          </div>
          <Switch
            checked={settings.same_day_reminder}
            disabled={!canEdit}
            onCheckedChange={(checked) => set("same_day_reminder", checked)}
          />
        </div>

        {settings.days_before === 0 && !settings.same_day_reminder && settings.enabled && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Aucun rappel ne sera envoyé : ni rappel à l'avance, ni rappel le jour même.
          </p>
        )}

        {/* Which appointments */}
        <div className="space-y-2">
          <Label>Types de rendez-vous concernés</Label>
          <Select
            value={settings.appointment_types}
            disabled={!canEdit}
            onValueChange={(v) => set("appointment_types", v as ReminderSettings["appointment_types"])}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(TYPE_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Template identity — rarely touched, so folded away. */}
        <details className="rounded-xl border border-gray-200 p-3">
          <summary className="cursor-pointer text-sm font-medium text-gray-700">
            Modèle WhatsApp (avancé)
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="tpl-name">Nom du modèle</Label>
              <Input
                id="tpl-name"
                value={settings.template_name}
                disabled={!canEdit}
                onChange={(e) => set("template_name", e.target.value)}
              />
              <p className="text-xs text-gray-500">Minuscules, chiffres et « _ » uniquement.</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="tpl-lang">Langue</Label>
              <Input
                id="tpl-lang"
                value={settings.template_lang}
                disabled={!canEdit}
                onChange={(e) => set("template_lang", e.target.value)}
              />
            </div>
          </div>
          <p className="mt-2 text-xs text-gray-500">
            WhatsApp refuse de recréer un modèle portant un nom et une langue déjà utilisés. Pour
            changer un texte déjà validé, modifiez-le dans WhatsApp Manager ou utilisez un nouveau
            nom.
          </p>
        </details>

        {/* Dry run */}
        <div className="space-y-2">
          <Button variant="outline" onClick={runPreview} disabled={previewing}>
            {previewing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />}
            Voir qui recevrait un rappel
          </Button>
          {preview && (
            <div className="rounded-xl border border-gray-200 bg-white p-3 text-sm">
              <p className="font-medium text-gray-800">
                {preview.sent} patient{preview.sent === 1 ? "" : "s"} seraient contactés
                {preview.failed > 0 && (
                  <span className="ml-1 text-red-700">
                    ({preview.failed} numéro{preview.failed === 1 ? "" : "x"} inutilisable
                    {preview.failed === 1 ? "" : "s"})
                  </span>
                )}
              </p>
              <ul className="mt-1 space-y-0.5 text-gray-600">
                {Object.entries(preview.windows ?? {}).map(([kind, w]: [string, any]) => (
                  <li key={kind}>
                    {kind === "same_day" ? "Le jour même" : "À l'avance"} : {w.sent} sur{" "}
                    {w.considered} rendez-vous
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-gray-500">
                Simulation : aucun message n'a été envoyé.
              </p>
            </div>
          )}
        </div>

        {canEdit && (
          <div className="flex justify-end border-t border-gray-100 pt-4">
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Enregistrer
            </Button>
          </div>
        )}
      </CardContent>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Soumettre le message à WhatsApp ?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>
                  Le message sera envoyé à WhatsApp pour validation sous le nom «{" "}
                  {settings.template_name} » ({settings.template_lang}).
                </p>
                <p>
                  WhatsApp refuse de recréer un modèle portant un nom déjà utilisé : si « {settings.template_name} »
                  existe déjà, la soumission sera rejetée et il faudra un nouveau nom.
                </p>
                <p className="font-medium">
                  Tant que la validation n'est pas accordée, les patients continuent de recevoir
                  l'ancien message.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={submit}>Soumettre</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

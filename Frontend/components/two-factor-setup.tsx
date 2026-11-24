"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { authApiClient } from "@/lib/auth-api"

/**
 * Enrôlement / désactivation du second facteur TOTP (OWASP A07).
 *
 * `enabled` vient de GET /api/settings, qui expose l'état qui fait foi
 * (users.two_factor_confirmed_at) — et non plus l'ancien réglage décoratif
 * user_settings.two_factor_enabled, qui n'était lu par personne.
 */
export default function TwoFactorSetup({
  enabled,
  onChanged,
}: {
  enabled: boolean
  onChanged?: () => void
}) {
  const [step, setStep] = useState<"idle" | "scan" | "codes" | "disable">("idle")
  const [secret, setSecret] = useState("")
  const [qrCode, setQrCode] = useState("")
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const startEnroll = async () => {
    setError("")
    setBusy(true)
    const res = await authApiClient.enrollTwoFactor()
    setBusy(false)
    if (!res.success) {
      setError(res.message || "Échec de l'enrôlement.")
      return
    }
    setSecret(res.secret || "")
    setQrCode(res.qrCode || "")
    setStep("scan")
  }

  const confirmEnroll = async () => {
    setError("")
    setBusy(true)
    const res = await authApiClient.confirmTwoFactor(code.trim())
    setBusy(false)
    if (!res.success) {
      setError(res.message || "Code invalide.")
      return
    }
    setRecoveryCodes(res.recoveryCodes || [])
    setCode("")
    setStep("codes")
    onChanged?.()
  }

  const disable = async () => {
    setError("")
    setBusy(true)
    const res = await authApiClient.disableTwoFactor(password)
    setBusy(false)
    if (!res.success) {
      setError(res.message || "Mot de passe invalide.")
      return
    }
    setPassword("")
    setStep("idle")
    onChanged?.()
  }

  const errorBox = error ? (
    <div className="p-2 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{error}</div>
  ) : null

  if (step === "scan") {
    return (
      <div className="space-y-3">
        <p className="text-xs text-gray-600">
          Scannez ce QR code avec Google Authenticator, Authy ou équivalent, puis saisissez le code affiché.
        </p>
        {qrCode ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qrCode} alt="QR code de configuration" className="mx-auto h-40 w-40" />
        ) : null}
        <p className="text-[10px] text-center text-gray-500 break-all">
          Saisie manuelle : <span className="font-mono">{secret}</span>
        </p>
        {errorBox}
        <div className="space-y-1">
          <Label htmlFor="tf-code" className="text-xs">
            Code à 6 chiffres
          </Label>
          <Input
            id="tf-code"
            autoComplete="one-time-code"
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="flex gap-2">
          <Button className="flex-1" onClick={confirmEnroll} disabled={busy || !code}>
            {busy ? "Vérification..." : "Activer"}
          </Button>
          <Button variant="ghost" onClick={() => setStep("idle")} disabled={busy}>
            Annuler
          </Button>
        </div>
      </div>
    )
  }

  if (step === "codes") {
    return (
      <div className="space-y-3">
        <p className="text-xs font-medium text-amber-700">
          Conservez ces codes de secours maintenant : ils ne seront plus jamais réaffichés. Sans eux, la perte de votre
          téléphone rendrait votre compte inaccessible.
        </p>
        <div className="grid grid-cols-2 gap-1 p-2 bg-gray-50 border rounded font-mono text-xs">
          {recoveryCodes.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
        <Button className="w-full" onClick={() => setStep("idle")}>
          J&apos;ai conservé mes codes
        </Button>
      </div>
    )
  }

  if (step === "disable") {
    return (
      <div className="space-y-3">
        <p className="text-xs text-gray-600">Confirmez votre mot de passe pour désactiver la double authentification.</p>
        {errorBox}
        <Input
          type="password"
          autoComplete="current-password"
          placeholder="Mot de passe actuel"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={busy}
        />
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="flex-1 text-red-600 hover:text-red-700 hover:bg-red-50 bg-transparent"
            onClick={disable}
            disabled={busy || !password}
          >
            {busy ? "..." : "Désactiver"}
          </Button>
          <Button variant="ghost" onClick={() => setStep("idle")} disabled={busy}>
            Annuler
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {errorBox}
      <p className="text-xs text-gray-600">
        Double authentification :{" "}
        <span className={enabled ? "font-medium text-green-700" : "font-medium text-gray-500"}>
          {enabled ? "activée" : "désactivée"}
        </span>
      </p>
      {enabled ? (
        <Button variant="outline" className="w-full bg-transparent" onClick={() => setStep("disable")}>
          Désactiver la double authentification
        </Button>
      ) : (
        <Button variant="outline" className="w-full bg-transparent" onClick={startEnroll} disabled={busy}>
          {busy ? "..." : "Activer la double authentification"}
        </Button>
      )}
    </div>
  )
}

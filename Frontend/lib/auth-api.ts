// Relative on purpose. A baked absolute host is wrong for every device
// except the one it names: "http://localhost:8000/api" sent the doctor's
// PC to its own machine, and an IP breaks when the router hands out a
// different one. "/api" always means "the host this page came from",
// which next.config.mjs then proxies to the backend server-side.
const AUTH_API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "/api"

export interface User {
  id: number
  name: string
  email: string
  role?: string
  permissions?: string | string[]
  created_at?: string
  updated_at?: string
}

export interface AuthResponse {
  success: boolean
  message?: string
  user?: User
  error?: string
  errors?: Record<string, string[]>
  /**
   * Le mot de passe est bon mais le second facteur reste à fournir : aucun
   * token n'a été émis. L'appelant doit demander le code puis appeler
   * `loginTwoFactor(challenge, code)`.
   */
  twoFactorRequired?: boolean
  challenge?: string
  /** Renseigné après une connexion par code de récupération, pour alerter. */
  recoveryCodesRemaining?: number | null
}

const TOKEN_KEY = "auth_token"

export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null
  return localStorage.getItem(TOKEN_KEY)
}

function saveAuthToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token)
}

export function clearAuthToken(): void {
  localStorage.removeItem(TOKEN_KEY)
}

class AuthApiClient {
  private baseURL: string

  constructor(baseURL: string) {
    this.baseURL = baseURL
  }

  private authHeaders(): Record<string, string> {
    const token = getAuthToken()
    return token ? { Authorization: `Bearer ${token}` } : {}
  }

  async getSetupStatus(): Promise<{ needsSetup: boolean }> {
    try {
      const response = await fetch(`${this.baseURL}/setup/status`, {
        headers: { Accept: "application/json" },
      })
      if (!response.ok) return { needsSetup: false }
      const data = await response.json()
      return { needsSetup: Boolean(data.needsSetup) }
    } catch {
      return { needsSetup: false }
    }
  }

  async createAdmin(name: string, email: string, password: string, passwordConfirmation: string): Promise<AuthResponse> {
    try {
      const response = await fetch(`${this.baseURL}/setup/create-admin`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          name,
          email,
          password,
          password_confirmation: passwordConfirmation,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        return {
          success: false,
          message: data.message || "Impossible de créer le compte administrateur.",
          error: data.error,
          errors: data.errors,
        }
      }

      if (data.token) {
        saveAuthToken(data.token)
      }

      return {
        success: true,
        user: data.user,
      }
    } catch (error) {
      console.error("Create admin error:", error)
      return {
        success: false,
        message: "Erreur réseau. Veuillez réessayer.",
        error: error instanceof Error ? error.message : "Unknown error",
      }
    }
  }

  async login(email: string, password: string): Promise<AuthResponse> {
    try {
      const response = await fetch(`${this.baseURL}/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ email, password }),
      })

      const data = await response.json()

      if (!response.ok) {
        return {
          success: false,
          message: data.message || "Login failed",
          error: data.error,
        }
      }

      // Double authentification active : le backend n'a volontairement PAS
      // émis de token, seulement un défi à courte durée de vie.
      if (data.two_factor_required) {
        return {
          success: false,
          twoFactorRequired: true,
          challenge: data.challenge,
        }
      }

      if (data.token) {
        saveAuthToken(data.token)
      }

      return {
        success: true,
        user: data.user,
      }
    } catch (error) {
      console.error("[v0] Login network error:", error)
      return {
        success: false,
        message: "Erreur réseau. Veuillez réessayer.",
        error: error instanceof Error ? error.message : "Unknown error",
      }
    }
  }

  /**
   * Deuxième étape de la connexion : échange le défi + un code (TOTP ou
   * code de récupération) contre le token.
   */
  async loginTwoFactor(challenge: string, code: string): Promise<AuthResponse> {
    try {
      const response = await fetch(`${this.baseURL}/login/two-factor`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ challenge, code }),
      })

      const data = await response.json()

      if (!response.ok || !data.token) {
        return {
          success: false,
          message: data.message || "Code invalide.",
        }
      }

      saveAuthToken(data.token)

      return {
        success: true,
        user: data.user,
        recoveryCodesRemaining: data.recovery_codes_remaining ?? null,
      }
    } catch (error) {
      console.error("[2fa] Network error:", error)
      return {
        success: false,
        message: "Erreur réseau. Veuillez réessayer.",
      }
    }
  }

  /** Démarre un enrôlement : renvoie le secret et le QR à scanner. */
  async enrollTwoFactor(): Promise<{ success: boolean; secret?: string; qrCode?: string; message?: string }> {
    try {
      const response = await fetch(`${this.baseURL}/user/two-factor/enroll`, {
        method: "POST",
        headers: { Accept: "application/json", ...this.authHeaders() },
      })
      const data = await response.json()
      return response.ok
        ? { success: true, secret: data.secret, qrCode: data.qr_code }
        : { success: false, message: data.message || "Échec de l'enrôlement." }
    } catch {
      return { success: false, message: "Erreur réseau." }
    }
  }

  /** Confirme l'enrôlement et récupère les codes de secours (affichés une seule fois). */
  async confirmTwoFactor(code: string): Promise<{ success: boolean; recoveryCodes?: string[]; message?: string }> {
    try {
      const response = await fetch(`${this.baseURL}/user/two-factor/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", ...this.authHeaders() },
        body: JSON.stringify({ code }),
      })
      const data = await response.json()
      return response.ok
        ? { success: true, recoveryCodes: data.recovery_codes }
        : { success: false, message: data.message || "Code invalide." }
    } catch {
      return { success: false, message: "Erreur réseau." }
    }
  }

  async disableTwoFactor(password: string): Promise<{ success: boolean; message?: string }> {
    try {
      const response = await fetch(`${this.baseURL}/user/two-factor`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Accept: "application/json", ...this.authHeaders() },
        body: JSON.stringify({ password }),
      })
      const data = await response.json()
      return { success: response.ok, message: data.message }
    } catch {
      return { success: false, message: "Erreur réseau." }
    }
  }

  async logout(): Promise<AuthResponse> {
    try {
      const response = await fetch(`${this.baseURL}/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...this.authHeaders(),
        },
      })

      clearAuthToken()

      const data = await response.json()

      return {
        success: true,
        message: data.message,
      }
    } catch (error) {
      clearAuthToken()
      return {
        success: false,
        message: "Erreur réseau. Veuillez réessayer.",
        error: error instanceof Error ? error.message : "Unknown error",
      }
    }
  }

  async logoutAllDevices(): Promise<AuthResponse> {
    try {
      const response = await fetch(`${this.baseURL}/logout-all`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...this.authHeaders(),
        },
      })

      clearAuthToken()

      const data = await response.json()

      return {
        success: true,
        message: data.message,
      }
    } catch (error) {
      clearAuthToken()
      return {
        success: false,
        message: "Erreur réseau. Veuillez réessayer.",
        error: error instanceof Error ? error.message : "Unknown error",
      }
    }
  }

  async getUser(): Promise<AuthResponse> {
    try {
      const token = getAuthToken()
      if (!token) {
        return { success: false, message: "Not authenticated" }
      }

      const response = await fetch(`${this.baseURL}/user`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
      })

      if (!response.ok) {
        clearAuthToken()
        return {
          success: false,
          message: "Not authenticated",
        }
      }

      const user = await response.json()

      return {
        success: true,
        user,
      }
    } catch (error) {
      return {
        success: false,
        message: "Erreur réseau. Veuillez réessayer.",
        error: error instanceof Error ? error.message : "Unknown error",
      }
    }
  }
}

export const authApiClient = new AuthApiClient(AUTH_API_BASE_URL)
import { getAuthToken, clearAuthToken } from "@/lib/auth-api"

// Relative on purpose. A baked absolute host is wrong for every device
// except the one it names: "http://localhost:8000/api" sent the doctor's
// PC to its own machine, and an IP breaks when the router hands out a
// different one. "/api" always means "the host this page came from",
// which next.config.mjs then proxies to the backend server-side.
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "/api"

// Backend origin (API base without the trailing "/api"). Document background
// images live outside the JSON API, under the backend's serve route, so we build
// their URLs from the SAME host the API uses. That host is reachable from every
// device the app already works on; a hardcoded 127.0.0.1 only resolves on the
// server machine, so backgrounds were blank on every other device.
export const BACKEND_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, "")

// Map a stored document-background value to an absolute, PUBLIC serve-route URL
// that an <img> can load (no auth) on any device, with CORS headers for PDF export.
// The DB stores "/storage/<folder>/<file>"; older code sometimes rewrote it to the
// serve route or prefixed a hardcoded host. We normalise all of these forms.
export function resolveDocumentBackgroundUrl(value?: string | null): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null

  // Reduce to a path, dropping any (possibly wrong) host.
  let path = trimmed
  if (/^https?:\/\//i.test(trimmed)) {
    try { path = new URL(trimmed).pathname } catch { path = trimmed }
  }
  if (!path.startsWith("/")) path = `/${path}`

  // Already the serve route: just prefix the correct host.
  if (/\/api\/settings\/(ordonnance|facture|certificate|analyse)-background\//.test(path)) {
    return `${BACKEND_ORIGIN}${path}`
  }

  // Public storage path: map the folder to its serve-route type.
  const m = path.match(/\/storage\/(ordonnances|factures|certificates|analyses)\/(.+)$/)
  if (m) {
    const type = m[1] === "ordonnances" ? "ordonnance" : m[1] === "factures" ? "facture" : m[1] === "analyses" ? "analyse" : "certificate"
    return `${BACKEND_ORIGIN}/api/settings/${type}-background/${m[2]}`
  }

  // Fallback: whatever path we have, on the correct host.
  return `${BACKEND_ORIGIN}${path}`
}


const requestCache = new Map<string, { data: any; timestamp: number }>()
const CACHE_DURATION = 30000 // 30 seconds

// The cache above is keyed only by URL, not by who's logged in. If a user
// logs out and a different one logs in within the same tab (no full reload),
// a still-fresh cached response from the previous session's token would be
// served straight from memory, bypassing the backend's real auth/role check
// for up to CACHE_DURATION. Call this on every login/logout so a session
// switch never displays another user's data.
export function clearRequestCache(): void {
  requestCache.clear()
}

export interface UserProfile {
  id: number
  name: string
  email: string
  phone?: string
  address?: string
  specialization?: string
  bio?: string
  license?: string
  experience?: string
  education?: string
  avatar?: string
  role?: string
}

export interface Patient {
  ID_patient: number
  first_name: string
  last_name: string
  birth_day?: string
  gender?: string
  CIN?: string | null
  guardian_cin?: string | null
  guardian_relation?: "father" | "mother" | null
  phone_num?: string
  mutuelle?: string | null
  allergies?: string
  chronic_conditions?: string
  email?: string | null
  notes?: string | null
  archived: number
  DDR?: string
  photo_base64?: string | null
  created_at?: string
  updated_at?: string
}

export interface Appointment {
  ID_RV: number
  appointment_date: string
  type: string
  status: string
  /** Waiting-room ticket, handed out when the patient leaves "Programmé". */
  queue_number?: number | null
  start_time?: string | null
  end_time?: string | null
  consultation_started_at?: string | null
  consultation_ended_at?: string | null
  diagnostic?: string
  mutuelle: boolean | number // Can be 0/1 from Laravel or boolean from frontend
  is_free_consultation?: boolean | number
  payement?: number
  total_fee?: number
  credit?: number
  ID_patient: number
  created_at?: string
  updated_at?: string
  patient: Patient
  notes?: string
  caseDescription?: CaseDescription
  medicaments?: Medicament[]
  analyses?: Analysis[]
  medical_acts?: string[]
}

export interface CaseDescription {
  case_description?: string
  weight?: number
  pulse?: number
  temperature?: number
  blood_pressure?: string
  tall?: number
  spo2?: null
  notes?: string
}

/** Prise en charge par un régime AMO, telle que publiée par l'organisme. */
export interface RemboursementRegime {
  regime: "CNSS" | "CNOPS"
  ean13: string
  nom: string
  dci: string | null
  presentation: string | null
  categorie: string | null
  remboursable: number
  ppv: string | number | null
  base: string | number | null
  taux: string | number | null
  montant_rembourse: string | number | null
  reste_a_charge: string | number | null
  montant_rembourse_ald: string | number | null
  reste_a_charge_ald: string | number | null
  taux_ald: string | number | null
  code_groupe: string | null
  match_score: string | number
  match_method: string
}

/** État d.une source lors du dernier relevé. */
export interface NewsSourceStatus {
  ok: boolean
  count: number
  label: string
  kind?: string
  home?: string
}

/** Jour de fermeture du cabinet. */
export interface ClosedDay {
  date: string
  reason: string | null
  /** RDV encore programmes ce jour-la (ni annules ni termines). */
  pending?: number
}

/** Rendez-vous touche par une fermeture — a replanifier par telephone. */
export interface ImpactedAppointment {
  ID_RV: number
  ID_patient: number
  status: string
  type: string
  start_time: string | null
  patient: { first_name: string; last_name: string; phone_num: string | null }
}

/** Article d.actualité médicale, normalisé quelle que soit la source. */
export interface MedicalNewsItem {
  source: string
  source_label: string
  source_home: string
  /** « Officiel », « Presse », « Spécialisé » — sert à regrouper les filtres. */
  source_kind?: string
  title: string
  url: string
  summary: string | null
  published_at: string | null
  category: string | null
  image: string | null
}

/** Prise en charge résumée, par régime, pour l.affichage en liste. */
export type RegimeCoverage = Partial<
  Record<"CNSS" | "CNOPS", { remboursable: boolean; taux: number | null; base: number | null }>
>

/** Membre du groupe de substitution officiel CNOPS. */
export interface EquivalentOfficiel {
  ean13: string
  nom: string
  dosage: string | null
  forme: string | null
  type: string | null
  ppv: string | number | null
  base: string | number | null
  economie: string | number | null
  economie_pct: string | number | null
  code_groupe: string | null
}

/** Équivalent issu du catalogue national (même DCI, ou substituable). */
export interface EquivalentCatalogue {
  id: number
  nom: string
  forme: string | null
  dosage: string | null
  presentation?: string | null
  pack_size?: number | null
  ppv: string | number | null
  ppv_unitaire?: string | number | null
  unite_conditionnement?: string | null
  is_princeps: number
  laboratoire: string | null
  /** Écart de prix en dirhams, seulement à conditionnement identique. */
  economie?: string | number | null
  economie_pct?: string | number | null
}

/** Le produit prescrit lui-même, référence de prix des équivalents. */
export interface EquivalentSource {
  id: number
  nom: string
  brand: string | null
  forme: string | null
  dosage: string | null
  presentation: string | null
  pack_size: number | null
  ppv: string | number | null
  ppv_unitaire: string | number | null
  unite_conditionnement: string | null
  /** DCI / matière première. */
  composition: string | null
  is_princeps: number
  laboratoire: string | null
  classe_therapeutique: string | null
}

/** Fiche de la base nationale, avant import dans le catalogue du cabinet. */
export interface ReferenceMedicament {
  id: number
  name: string
  brand: string | null
  form: string | null
  dosage: string | null
  presentation: string | null
  ppv: string | number | null
  prix_hospitalier: string | number | null
  composition: string | null
  atc_code: string | null
  is_princeps: number
  laboratoire: string | null
  classe_therapeutique: string | null
  remboursable: boolean
}

export interface Medicament {
  ID_Medicament: number
  id?: number
  /** Identifiant dans la base nationale, quand le produit en provient. */
  ref_id?: number | null
  /** Nom de marque sans le dosage (« AMOXIL » pour « AMOXIL 1 G »). */
  brand?: string | null
  name: string
  price: number | null
  prix_hospitalier?: number | null
  description?: string
  dosage?: string
  composition?: string
  'Classe_thérapeutique'?: string
  Code_ATCv?: string
  type?: string
  type_category?: string
  laboratory?: string
  statut?: string
  archived: boolean | number
  is_favorite?: boolean | number
  created_at?: string
  updated_at?: string
  pivot?: {
    dosage?: string
    frequence?: string
    duree?: string
    /** Dose unit chosen for this prescription line (cp, UI, ml…); "" = derived. */
    unite?: string
    ordonnance_no?: number
  }
}

export interface StockItem {
  ID_Stock: number
  id?: number
  name: string
  quantity: number
  threshold?: number | null
  unit?: string | null
  supplier?: string | null
  purchase_price?: number | null
  expiration_date?: string | null
  archived: boolean | number
  is_low_stock?: boolean
  is_expiring_soon?: boolean
  created_at?: string
  updated_at?: string
}

export interface Analysis {
  ID_Analyse: number
  type_analyse: string
  departement?: string
  archived?: boolean | number // Backend returns 0/1, frontend uses boolean
  is_favorite?: boolean | number
  created_at?: string
  updated_at?: string
}

export interface PatientDocument {
  id: number
  ID_patient: number
  document_name: string
  document_type: string
  file_path: string
  file_size: number
  uploaded_at: string
}

// AI patient summary — mirrors PatientSummaryResource on the Laravel side
// (Backend/MediAssist/app/Http/Resources/PatientSummaryResource.php).
export interface AiSummaryContent {
  overview: string
  active_problems: string[]
  chronic_conditions: string[]
  allergies: string[]
  risk_factors: string[]
  current_treatment: string[]
  key_findings: string[]
  notable_evolutions: string[]
  past_history: string[]
  attention_flags: string[]
  recommended_followup: string | null
  timeline_highlights: Array<{ date: string; event: string }>
}

export interface PatientSummary {
  id: number
  patient_id: number
  status: "pending" | "completed" | "failed"
  summary?: AiSummaryContent
  meta?: {
    provider: string | null
    model: string | null
    tokens_prompt: number | null
    tokens_completion: number | null
    latency_ms: number | null
  }
  error?: {
    code: string | null
    message: string | null
  }
  disclaimer: string
  requested_at: string | null
  completed_at: string | null
}

export interface ApiResponse<T> {
  success: boolean
  message?: string
  data?: T
  error?: string
  errors?: Record<string, string[]>
  meta?: {
    current_page: number
    last_page: number
    total: number
    per_page: number
    [key: string]: any
  }
}

// A "Lettres" document: free-text content, never linked to a patient. There
// is no title field in the editor UI — the backend derives one from the
// content when it isn't supplied.
interface CustomDocumentRecord {
  id: number
  title: string
  content: string
  created_at?: string
  updated_at?: string
}

class ApiClient {
  private baseURL: string

  constructor(baseURL: string) {
    this.baseURL = baseURL
  }

  private async request<T>(endpoint: string, options: RequestInit = {}, skipCache = false): Promise<ApiResponse<T>> {
    try {
      const url = `${this.baseURL}${endpoint}`

      if (!skipCache && (options.method === undefined || options.method === "GET")) {
        const cached = requestCache.get(url)
        if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
          return {
            success: true,
            data: cached.data as T,
          }
        }
      }

      let headers: Record<string, string> = {
        Accept: "application/json",
      }

      if (options.headers) {
        Object.assign(headers, options.headers)
      }

      // Attach Bearer token if available
      const token = getAuthToken()
      if (token) {
        headers["Authorization"] = `Bearer ${token}`
      }

      const response = await fetch(url, {
        ...options,
        headers,
      })

      if (!response.ok) {
        if (response.status === 401) {
          // Token missing/invalid/expired on a now-protected endpoint: the
          // session is over server-side, so clear it and send the user back
          // to login instead of leaving every page showing a raw "Unauthenticated."
          // error. Skip on the login/setup screens themselves to avoid a loop.
          clearAuthToken()
          requestCache.clear()
          if (typeof window !== "undefined" && !["/login", "/setup"].includes(window.location.pathname)) {
            window.location.href = "/login"
          }
        }

        try {
          const errorData = await response.json()
          return {
            success: false,
            message: errorData.message || `HTTP ${response.status}: ${response.statusText}`,
            errors: errorData.errors,
            error: JSON.stringify(errorData),
          }
        } catch {
          const textResponse = await response.text()
          return {
            success: false,
            message: `HTTP ${response.status}: ${response.statusText}`,
            error: textResponse,
          }
        }
      }
      const data = await response.json()

      if (options.method === undefined || options.method === "GET") {
        requestCache.set(url, { data, timestamp: Date.now() })
      }

      return {
        success: true,
        data: data as T,
      }
    } catch (error) {
      let errorMessage = "Erreur réseau. Veuillez réessayer."
      if (error instanceof TypeError && error.message.includes("fetch")) {
        errorMessage = "Impossible de contacter le serveur. Vérifiez votre connexion."
      } else if (error instanceof SyntaxError) {
        errorMessage = "Réponse du serveur invalide."
      }

      console.error("[api] request failed:", error)

      return {
        success: false,
        message: errorMessage,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async getAppointments(date?: string, skipCache = false): Promise<
    ApiResponse<{
      appointments: Appointment[]
      grouped: Record<string, Appointment[]>
      count: number
      date: string
    }>
  > {
    const endpoint = date ? `/appointments/${date}` : "/appointments"
    return this.request(endpoint, {}, skipCache)
  }

  /** Renumber the waiting-room queue: `ids` is the new order, tickets become 1..N. */
  async reorderQueue(ids: number[]): Promise<ApiResponse<null>> {
    return this.request("/appointments/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    })
  }

  async getMonthlyCounts(yearMonth: string): Promise<ApiResponse<Record<string, number>>> {
    const response = await this.request<Record<string, number> | { data: Record<string, number> }>(
      `/appointments/monthly-counts/${yearMonth}`,
    )

    if (response.success && response.data) {
      const data = response.data as any
      // If data has a 'data' property, extract it; otherwise use data directly
      const counts = data.data || data
      return {
        success: true,
        data: counts as Record<string, number>,
      }
    }

    return response as ApiResponse<Record<string, number>>
  }

  async updateAppointmentStatus(
    appointmentId: number,
    status: string,
  ): Promise<
    ApiResponse<{
      status: string
      colors?: {
        bg?: string
        border?: string
        text?: string
      }
    }>
  > {
    return this.request("/appointments/update-status", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        appointment_id: appointmentId,
        status, // This should be the English key like 'consulting', 'waiting', etc.
      }),
    })
  }

  /** `value` makes this idempotent; omitting it flips, as the endpoint
   *  originally did. Prefer passing the value you want: a flip sent twice
   *  (because the board showed a stale state) lands back where it started. */
  async toggleMutuelle(appointmentId: number, value?: boolean): Promise<ApiResponse<{ mutuelle: number | boolean }>> {
    return this.request("/appointments/toggle-mutuelle", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        value === undefined
          ? { appointment_id: appointmentId }
          : { appointment_id: appointmentId, mutuelle: value },
      ),
    })
  }

  async toggleFreeConsultation(
    appointmentId: number,
  ): Promise<ApiResponse<{ is_free_consultation: number | boolean; payement: number }>> {
    return this.request("/appointments/toggle-free-consultation", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        appointment_id: appointmentId,
      }),
    })
  }

  async updateAppointmentDetails(
    appointmentId: number,
    details: {
      case_description?: string
      weight?: number
      pulse?: number
      temperature?: number
      blood_pressure?: string
      tall?: number
      spo2?: null
      DDR?: string
      notes?: string
      diagnostic?: string
      custom_measures_values?: Record<string, string>
      medicaments?: Array<{
        // Either a catalog id, or a free-text name for a drug not in the catalog.
        ID_Medicament?: number
        custom_name?: string
        dosage?: string
        frequence?: string
        duree?: string
        /** Dose unit chosen by the doctor (cp, UI, ml…); "" = derived from the form. */
        unite?: string
        ordonnance_no?: number
      }>
      analyses?: Array<{
        ID_Analyse: number
      }>
    },
  ): Promise<ApiResponse<void>> {
    return this.request(`/appointments/${appointmentId}/details`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(details),
    })
  }

  async getLastAppointmentInfo(appointmentId: number): Promise<
    ApiResponse<{
      date: string
      medicaments: Array<{
        id: number
        name: string
        dosage?: string
        frequence?: string
        duree?: string
      }>
      analyses: Array<{
        id: number
        name: string
      }>
      case_description?: string
    }>
  > {
    return this.request(`/appointments/${appointmentId}/last-info`, {}, true)
  }

  async updatePrice(appointmentId: number, price: number, medicalActs?: Array<string | { name: string; price: number }>): Promise<ApiResponse<{ price: number; medical_acts?: Array<string | { name: string; price: number }> }>> {
    return this.request("/appointments/update-price", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        appointment_id: appointmentId,
        price,
        medical_acts: medicalActs,
      }),
    })
  }

  async getEditData(appointmentId: number): Promise<
    ApiResponse<{
      appointment: Appointment
      available_medicaments: Medicament[]
      available_analyses: Analysis[]
    }>
  > {
    const url = `${this.baseURL}/appointments/${appointmentId}/edit-data`
    requestCache.delete(url)
    return this.request(`/appointments/${appointmentId}/edit-data`)
  }

  async createAppointment(appointmentData: {
    patient_id: number
    type: "Consultation" | "Control"
    appointment_date: string
    notes?: string
  }): Promise<ApiResponse<Appointment>> {
    return this.request("/appointments/v1", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(appointmentData),
    })
  }

  async createAppointmentFull(appointmentData: {
    patient_id: number
    appointment_type: "consultation" | "controle"
    appointment_date_hidden: string
    patient_notes?: string
  }): Promise<ApiResponse<Appointment>> {
    return this.request("/appointments", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(appointmentData),
    })
  }

  async addControlAppointment(patientId: number, date?: string): Promise<ApiResponse<Appointment>> {
    return this.request(`/appointments/${patientId}/add-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: date ? JSON.stringify({ date }) : undefined,
    }, true)
  }

  // Search endpoints
  async searchPatients(term: string): Promise<ApiResponse<Patient[]>> {
    return this.request(`/patients/search?term=${encodeURIComponent(term)}`)
  }

  async searchMedicaments(query: string, showArchived = false): Promise<ApiResponse<Medicament[]>> {
    const params = new URLSearchParams()
    params.append("term", query)
    if (showArchived) params.append("archived", "true")

    const endpoint = `/medicaments/search?${params.toString()}`

    const response = await this.request<{ success: boolean; data: Medicament[] }>(endpoint)

    // Transform the response to extract the data array
    if (response.success && response.data) {
      return {
        success: true,
        data: (response.data.data || response.data) as Medicament[],
        message: response.message
      }
    }

    return {
      success: response.success,
      message: response.message,
      error: response.error,
      data: []
    } as ApiResponse<Medicament[]>
  }

  async searchAnalyses(query: string, showArchived = false): Promise<ApiResponse<Analysis[]>> {
    const params = new URLSearchParams()
    params.append("term", query)
    if (showArchived) params.append("archived", "true")

    const endpoint = `/analyses/search?${params.toString()}`

    const response = await this.request<{ success: boolean; data: Analysis[] }>(endpoint)

    // Transform the response to extract the data array
    if (response.success && response.data) {
      return {
        success: true,
        data: (response.data.data || response.data) as Analysis[],
      }
    }

    return {
      success: response.success,
      message: response.message,
      error: response.error,
      data: [] // Return empty array on error/empty to match expected type or handle gracefully
    } as ApiResponse<Analysis[]>
  }

  generateCertificatePDF(certificateId: number): string {
    // The backend returns certificate data which can be printed
    return `${this.baseURL}/certificates/${certificateId}`
  }

  // Certificate management endpoints
  async getCertificates(patientId: number, skipCache = false): Promise<
    ApiResponse<
      Array<{
        id: number
        ID_CM?: number
        start_date: string
        end_date: string
        content: string
        ID_patient?: number
      }>
    >
  > {
    return this.request(`/certificates/patient/${patientId}`, {}, skipCache)
  }

  async getCertificate(certificateId: number): Promise<
    ApiResponse<{
      id: number
      ID_CM?: number
      start_date: string
      end_date: string
      content: string
      ID_patient: number
    }>
  > {
    return this.request(`/certificates/${certificateId}`)
  }

  async createCertificate(
    patientId: number,
    certificateData: {
      start_date: string
      end_date: string
      content: string
    },
  ): Promise<
    ApiResponse<{
      id: number
      ID_CM?: number
      start_date: string
      end_date: string
      content: string
      ID_patient: number
    }>
  > {
    return this.request("/certificates", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...certificateData,
        ID_patient: patientId,
      }),
    })
  }

  async deleteCertificate(certificateId: number): Promise<ApiResponse<{ message: string }>> {
    return this.request(`/certificates/${certificateId}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
      },
    })
  }

  // Custom document ("Lettres" — free-text documents, never linked to a
  // patient) management endpoints. There is no title field in the editor
  // UI: the backend derives one from the content when it isn't supplied.
  async getAllCustomDocuments(skipCache = false): Promise<
    ApiResponse<{
      success: boolean
      customDocuments: CustomDocumentRecord[]
    }>
  > {
    return this.request(`/custom-documents`, {}, skipCache)
  }

  async getCustomDocument(customDocumentId: number, skipCache = false): Promise<
    ApiResponse<{
      success: boolean
      customDocument: CustomDocumentRecord
    }>
  > {
    return this.request(`/custom-documents/${customDocumentId}`, {}, skipCache)
  }

  async createCustomDocument(documentData: {
    content: string
    title?: string
  }): Promise<
    ApiResponse<{
      success: boolean
      message?: string
      customDocument: CustomDocumentRecord
    }>
  > {
    return this.request("/custom-documents", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(documentData),
    })
  }

  async updateCustomDocument(
    customDocumentId: number,
    documentData: {
      content: string
      title?: string
    },
  ): Promise<
    ApiResponse<{
      success: boolean
      message?: string
      customDocument: CustomDocumentRecord
    }>
  > {
    return this.request(`/custom-documents/${customDocumentId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(documentData),
    })
  }

  async deleteCustomDocument(customDocumentId: number): Promise<ApiResponse<{ message: string }>> {
    return this.request(`/custom-documents/${customDocumentId}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
      },
    })
  }

  // Patient management endpoints
  async getPatients(
    showArchived = false,
    page = 1,
    perPage = 10,
    filters: {
      sort_by?: "first_name" | "birth_day" | "created_at" | "last_appointment_date"
      sort_dir?: "asc" | "desc"
      gender?: "Male" | "Female"
      mutuelle?: boolean
      blood_type?: string
      min_age?: number
      max_age?: number
      has_credit?: boolean
    } = {},
  ): Promise<ApiResponse<any>> {
    const params = new URLSearchParams()
    if (showArchived) params.append("archived", "true")
    params.append("page", page.toString())
    params.append("per_page", perPage.toString())
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        params.append(key, String(value))
      }
    })

    const endpoint = `/patients?${params.toString()}`

    // Always fetch fresh: the list changes on archive/restore/create/edit, and a
    // stale cache entry would otherwise hide the change until a full page refresh.
    const cacheKey = `${this.baseURL}${endpoint}`
    requestCache.delete(cacheKey)

    const response = await this.request(endpoint)

    return response
  }

  async getPatient(id: number): Promise<ApiResponse<Patient>> {
    return this.request(`/patients/${id}`)
  }

  // ── AI Patient Summary ─────────────────────────────────────────────────────
  // These two methods use a direct fetch (not the generic request()) on
  // purpose: request() collapses the HTTP status into a string message,
  // but the summary UX needs the exact code to tell apart 422 (dossier
  // incomplet), 429 (rate limit), 503 (service IA indisponible) and 404
  // (aucun résumé encore). Same direct-fetch style as uploadPatientDocument,
  // plus the Bearer token (these routes are behind auth:sanctum — étape 13).
  private async summaryFetch(
    endpoint: string,
    options: RequestInit = {},
  ): Promise<ApiResponse<PatientSummary> & { status?: number }> {
    try {
      const headers: Record<string, string> = {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...((options.headers as Record<string, string>) || {}),
      }
      const token = getAuthToken()
      if (token) headers["Authorization"] = `Bearer ${token}`

      const response = await fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers })
      const data = await response.json().catch(() => null)

      if (!response.ok) {
        return {
          success: false,
          status: response.status,
          message: (data && data.message) || `HTTP ${response.status}`,
        }
      }
      return { success: true, status: response.status, data: data as PatientSummary }
    } catch (error) {
      return {
        success: false,
        message: "Impossible de contacter le serveur.",
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  // POST /patients/{id}/summary — generates a new summary (or returns the
  // cached one server-side if the dossier is unchanged and force=false).
  async generatePatientSummary(
    patientId: number,
    options: { force?: boolean; language?: "fr" | "en" } = {},
  ): Promise<ApiResponse<PatientSummary> & { status?: number }> {
    return this.summaryFetch(`/patients/${patientId}/summary`, {
      method: "POST",
      body: JSON.stringify(options),
    })
  }

  // GET /patients/{id}/summary — last persisted summary, no Django call.
  // 404 (aucun résumé encore) is an expected, non-error state for the UI.
  async getPatientSummary(
    patientId: number,
  ): Promise<ApiResponse<PatientSummary> & { status?: number }> {
    return this.summaryFetch(`/patients/${patientId}/summary`)
  }

  async createPatient(patientData: {
    first_name: string
    last_name: string
    birth_day: string
    gender: "Male" | "Female"
    CIN?: string
    guardian_cin?: string
    guardian_relation?: string
    phone_num: string
    email?: string
    mutuelle?: string
    allergies?: string
    chronic_conditions?: string
    notes?: string
    photo_base64?: string
  }): Promise<ApiResponse<Patient>> {
    const requestBody = {
      first_name: patientData.first_name,
      last_name: patientData.last_name,
      birth_day: patientData.birth_day,
      gender: patientData.gender,
      CIN: patientData.CIN || null,
      guardian_cin: patientData.guardian_cin || null,
      guardian_relation: patientData.guardian_relation || null,
      phone_num: patientData.phone_num,
      email: patientData.email || null,
      mutuelle: patientData.mutuelle === 'AUTRE' && (patientData as any).autre_mutuelle
        ? (patientData as any).autre_mutuelle
        : (patientData.mutuelle || null),
      allergies: patientData.allergies || null,
      chronic_conditions: patientData.chronic_conditions || null,
      notes: patientData.notes || null,
      photo_base64: patientData.photo_base64 || null,
    }

    const response = this.request<Patient>("/patients", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    })

    return response
  }

  async updatePatient(
    id: number,
    patientData: {
      first_name: string
      last_name: string
      birth_day: string
      gender: "Male" | "Female"
      CIN?: string
      guardian_cin?: string
      guardian_relation?: string
      phone_num: string
      email?: string
      mutuelle?: string
      allergies?: string
      chronic_conditions?: string
      notes?: string
      photo_base64?: string
    },
  ): Promise<ApiResponse<Patient>> {
    return this.request(`/patients/${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(patientData),
    })
  }

  async archivePatient(
    id: number,
    archived: boolean,
    fromArchived = false,
  ): Promise<
    ApiResponse<{
      success: boolean
      archived: boolean
      message: string
      redirect: string
    }>
  > {
    return this.request(`/patients/${id}/archive`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        archived,
        fromArchived,
      }),
    })
  }

  async searchPatientsDetailed(
    term: string,
    showArchived = false,
  ): Promise<
    ApiResponse<
      Array<{
        id: number
        name: string
        cin: string
        phone: string
        email?: string
        gender: string
        age?: number
        last_visit?: string
        next_visit?: string
        archived: boolean
        birth_day: string
      }>
    >
  > {
    const params = new URLSearchParams()
    params.append("term", term)
    if (showArchived) params.append("archived", "true")

    const endpoint = `/patients/search?${params.toString()}`

    const response = await this.request<any>(endpoint)

    return response as any
  }

  // Medicament management endpoints
  async getMedicaments(showArchived = false, page = 1, perPage = 50): Promise<ApiResponse<Medicament[]>> {
    const params = new URLSearchParams()
    if (showArchived) params.append("archived", "true")
    params.append("page", String(page))
    params.append("per_page", String(perPage))

    const endpoint = `/medicaments?${params.toString()}`

    const cacheKey = `${this.baseURL}${endpoint}`
    requestCache.delete(cacheKey)

    const response = await this.request<{ success: boolean; data: Medicament[]; meta?: ApiResponse<Medicament[]>["meta"] }>(endpoint)

    // Transform the response to extract the data array
    if (response.success && response.data) {
      const extractedData = response.data.data || response.data
      return {
        success: true,
        data: extractedData as Medicament[],
        meta: response.data.meta,
      }
    }

    return {
      success: response.success,
      message: response.message,
      error: response.error,
      data: []
    } as ApiResponse<Medicament[]>
  }

  // ── Base de référence nationale (schéma med_ref) ──────────────────────
  // Alimentée par scripts/med-scraper. Absente, ces routes répondent
  // `available: false` et l'interface masque simplement les sections.

  // `request()` renvoie toujours { success, data: <corps de la réponse> } :
  // ces méthodes déballent `data` pour livrer directement le corps envoyé par
  // l'API, sans quoi les clés de premier niveau (coverage, regimes…) sont
  // silencieusement perdues.

  /** Prise en charge CNSS et CNOPS pour un médicament du catalogue. */
  async getMedicamentRemboursement(id: number): Promise<{
    available: boolean
    matched?: boolean
    regimes: RemboursementRegime[]
  }> {
    const r = await this.request<{
      available?: boolean
      matched?: boolean
      regimes?: RemboursementRegime[]
    }>(`/medicaments/${id}/remboursement`)
    const b = r.data
    return {
      available: r.success && b?.available !== false,
      matched: b?.matched,
      regimes: b?.regimes ?? [],
    }
  }

  /** Équivalents : groupe officiel CNOPS, substituables, et même DCI. */
  async getMedicamentEquivalents(id: number): Promise<{
    available: boolean
    matched?: boolean
    source: EquivalentSource | null
    officiels: EquivalentOfficiel[]
    substituables: EquivalentCatalogue[]
    meme_dci: EquivalentCatalogue[]
  }> {
    const r = await this.request<{
      available?: boolean
      matched?: boolean
      source?: EquivalentSource | null
      officiels?: EquivalentOfficiel[]
      substituables?: EquivalentCatalogue[]
      meme_dci?: EquivalentCatalogue[]
    }>(`/medicaments/${id}/equivalents`)
    const b = r.data
    return {
      available: r.success && b?.available !== false,
      matched: b?.matched,
      source: b?.source ?? null,
      officiels: b?.officiels ?? [],
      substituables: b?.substituables ?? [],
      meme_dci: b?.meme_dci ?? [],
    }
  }

  /**
   * Prise en charge de toute une page du catalogue en une requête.
   * Renvoie { [ID_Medicament]: { CNSS?: {...}, CNOPS?: {...} } }.
   */
  async getMedicamentCoverage(
    ids: number[],
  ): Promise<{ available: boolean; coverage: Record<string, RegimeCoverage> }> {
    if (ids.length === 0) return { available: true, coverage: {} }
    const r = await this.request<{
      available?: boolean
      coverage?: Record<string, RegimeCoverage>
    }>(`/medicaments/reference/coverage?ids=${ids.join(",")}`)
    const b = r.data
    return {
      available: r.success && b?.available !== false,
      coverage: b?.coverage ?? {},
    }
  }

  /**
   * Actualites medicales marocaines, agregees cote serveur depuis les
   * sources officielles (ANAM, CNSS, medicament.ma) et mises en cache 30 min.
   */
  async getMedicalNews(refresh = false): Promise<{
    items: MedicalNewsItem[]
    sources: Record<string, NewsSourceStatus>
    fetched_at: string | null
  }> {
    const r = await this.request<{
      items?: MedicalNewsItem[]
      sources?: Record<string, NewsSourceStatus>
      fetched_at?: string
    }>(`/news`, {}, refresh)
    return {
      items: r.data?.items ?? [],
      sources: r.data?.sources ?? {},
      fetched_at: r.data?.fetched_at ?? null,
    }
  }

  // ── Jours de fermeture du cabinet ────────────────────────────────────

  /** Jours fermés sur une période, avec le nombre de RDV encore programmés. */
  async getClosedDays(from?: string, to?: string): Promise<ClosedDay[]> {
    const qs = new URLSearchParams()
    if (from) qs.set("from", from)
    if (to) qs.set("to", to)
    const suffix = qs.toString() ? "?" + qs.toString() : ""
    const r = await this.request<{ closed_days?: ClosedDay[] }>(`/closed-days${suffix}`, {}, true)
    return r.data?.closed_days ?? []
  }

  /** Qui est déjà programmé ce jour-là — la liste à appeler avant de fermer. */
  async getClosedDayImpact(date: string): Promise<{ count: number; appointments: ImpactedAppointment[] }> {
    const r = await this.request<{ count?: number; appointments?: ImpactedAppointment[] }>(
      `/closed-days/impact/${date}`, {}, true)
    return { count: r.data?.count ?? 0, appointments: r.data?.appointments ?? [] }
  }

  /** Ferme une journée. Renvoie les RDV à replanifier avec les patients. */
  async closeDay(date: string, reason?: string): Promise<{
    success: boolean
    message?: string
    pending_count: number
    appointments: ImpactedAppointment[]
  }> {
    const r = await this.request<{
      message?: string
      pending_count?: number
      appointments?: ImpactedAppointment[]
    }>("/closed-days", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, reason }),
    }, true)
    return {
      success: r.success,
      message: r.data?.message ?? r.message,
      pending_count: r.data?.pending_count ?? 0,
      appointments: r.data?.appointments ?? [],
    }
  }

  /** Rouvre une journée. */
  async reopenDay(date: string): Promise<{ success: boolean; message?: string }> {
    const r = await this.request<{ message?: string }>(`/closed-days/${date}`, { method: "DELETE" }, true)
    return { success: r.success, message: r.data?.message ?? r.message }
  }

  /** Recherche dans la base nationale, pour importer dans le catalogue. */
  async searchMedicamentReference(
    q: string,
  ): Promise<{ available: boolean; results: ReferenceMedicament[] }> {
    const r = await this.request<{ available?: boolean; results?: ReferenceMedicament[] }>(
      `/medicaments/reference/search?q=${encodeURIComponent(q)}`,
    )
    const b = r.data
    return { available: r.success && b?.available !== false, results: b?.results ?? [] }
  }

  /** Copie des produits de la base nationale vers le catalogue du cabinet. */
  async importMedicamentReference(
    refIds: number[],
  ): Promise<{ success: boolean; created: number; updated: number; message?: string }> {
    const r = await this.request<{ created?: number; updated?: number; message?: string }>(
      "/medicaments/reference/import",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref_ids: refIds }),
      },
    )
    return {
      success: r.success,
      created: r.data?.created ?? 0,
      updated: r.data?.updated ?? 0,
      message: r.data?.message ?? r.message,
    }
  }

  /**
   * Ajoute (ou retrouve) dans le catalogue du cabinet un produit de la base
   * nationale, et renvoie sa ligne de catalogue : c'est ce qui permet de
   * remplacer un médicament par un équivalent sans l'inscrire « hors liste ».
   * `resolved: false` signifie que le produit n'a pas pu être identifié avec
   * certitude — l'appelant doit alors retomber sur la saisie libre.
   */
  async adoptReferenceMedicament(choice: {
    ref_id?: number | null
    ean13?: string | null
    name?: string | null
    forme?: string | null
    dosage?: string | null
  }): Promise<{ success: boolean; resolved: boolean; status?: string; medicament?: Medicament }> {
    const r = await this.request<{
      resolved?: boolean
      status?: string
      medicament?: Medicament
    }>("/medicaments/reference/adopt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ref_id: choice.ref_id ?? null,
        ean13: choice.ean13 ?? null,
        name: choice.name ?? null,
        forme: choice.forme ?? null,
        dosage: choice.dosage ?? null,
      }),
    })
    return {
      success: r.success,
      resolved: Boolean(r.data?.resolved && r.data?.medicament),
      status: r.data?.status,
      medicament: r.data?.medicament,
    }
  }

  async createMedicament(medicamentData: {
    name: string
    price?: number | null
    prix_hospitalier?: number | null
    dosage?: string
    composition?: string
    type?: string
    type_category?: string
    laboratory?: string
    statut?: string
    Classe_thérapeutique?: string
    Code_ATCv?: string
  }): Promise<ApiResponse<Medicament>> {
    return this.request("/medicaments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(medicamentData),
    })
  }

  async updateMedicament(
    id: number,
    medicamentData: {
      name: string
      price?: number | null
      prix_hospitalier?: number | null
      dosage?: string
      composition?: string
      type?: string
      type_category?: string
      laboratory?: string
      statut?: string
      Classe_thérapeutique?: string
      Code_ATCv?: string
    },
  ): Promise<ApiResponse<Medicament>> {
    return this.request(`/medicaments/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(medicamentData),
    })
  }

  async archiveMedicament(id: number, archived?: boolean): Promise<ApiResponse<Medicament>> {
    if (archived !== undefined) {
      // Toggle to specific state
      return this.request(`/medicaments/${id}/archive`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ archived }),
      })
    } else {
      // Just archive (original behavior)
      return this.request(`/medicaments/${id}/archive`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
      })
    }
  }

  async restoreMedicament(id: number): Promise<ApiResponse<Medicament>> {
    return this.request(`/medicaments/${id}/restore`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
    })
  }

  async toggleFavoriteMedicament(id: number): Promise<ApiResponse<Medicament>> {
    return this.request(`/medicaments/${id}/favorite`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
    }, true)
  }

  // Stock management endpoints
  async getStock(showArchived = false, page = 1, perPage = 50): Promise<ApiResponse<StockItem[]>> {
    const params = new URLSearchParams()
    if (showArchived) params.append("archived", "true")
    params.append("page", String(page))
    params.append("per_page", String(perPage))

    const endpoint = `/stock?${params.toString()}`

    const cacheKey = `${this.baseURL}${endpoint}`
    requestCache.delete(cacheKey)

    const response = await this.request<{ success: boolean; data: StockItem[]; meta?: ApiResponse<StockItem[]>["meta"] }>(endpoint)

    if (response.success && response.data) {
      const extractedData = response.data.data || response.data
      return {
        success: true,
        data: extractedData as StockItem[],
        meta: response.data.meta,
      }
    }

    return {
      success: response.success,
      message: response.message,
      error: response.error,
      data: []
    } as ApiResponse<StockItem[]>
  }

  async searchStock(query: string, showArchived = false): Promise<ApiResponse<StockItem[]>> {
    const params = new URLSearchParams()
    params.append("term", query)
    if (showArchived) params.append("archived", "true")

    const endpoint = `/stock/search?${params.toString()}`

    const response = await this.request<{ success: boolean; data: StockItem[] }>(endpoint)

    if (response.success && response.data) {
      return {
        success: true,
        data: (response.data.data || response.data) as StockItem[],
        message: response.message
      }
    }

    return {
      success: response.success,
      message: response.message,
      error: response.error,
      data: []
    } as ApiResponse<StockItem[]>
  }

  async createStockItem(stockData: {
    name: string
    quantity: number
    threshold?: number | null
    unit?: string
    supplier?: string
    purchase_price?: number | null
    expiration_date?: string | null
  }): Promise<ApiResponse<StockItem>> {
    return this.request("/stock", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(stockData),
    })
  }

  async updateStockItem(
    id: number,
    stockData: {
      name: string
      quantity: number
      threshold?: number | null
      unit?: string
      supplier?: string
      purchase_price?: number | null
      expiration_date?: string | null
    },
  ): Promise<ApiResponse<StockItem>> {
    return this.request(`/stock/${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(stockData),
    })
  }

  async archiveStockItem(id: number): Promise<ApiResponse<StockItem>> {
    return this.request(`/stock/${id}/archive`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
    })
  }

  async restoreStockItem(id: number): Promise<ApiResponse<StockItem>> {
    return this.request(`/stock/${id}/restore`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
    })
  }

  async adjustStockQuantity(id: number, delta: number): Promise<ApiResponse<StockItem>> {
    return this.request(`/stock/${id}/adjust-quantity`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ delta }),
    }, true)
  }

  // Analysis management endpoints
  async getAnalyses(showArchived = false, page = 1): Promise<ApiResponse<any>> {
    const params = new URLSearchParams()
    if (showArchived) params.append("archived", "1")
    if (page > 1) params.append("page", page.toString())

    const endpoint = `/analyses?${params.toString()}`

    const cacheKey = `${this.baseURL}${endpoint}`
    requestCache.delete(cacheKey)

    const response = await this.request<any>(endpoint)

    if (response.success && response.data) {
      // Check for Laravel pagination structure
      // response.data.data refers to the 'data' property of the JSON response, which is the paginator object
      const paginator = response.data.data

      // The actual items are inside the 'data' property of the paginator object
      if (paginator && paginator.data && Array.isArray(paginator.data)) {
        return {
          success: true,
          data: paginator.data,
          meta: {
            current_page: paginator.current_page,
            last_page: paginator.last_page,
            total: paginator.total,
            per_page: paginator.per_page
          }
        } as any
      }

      const extractedData = response.data.data || response.data
      return {
        success: true,
        data: extractedData,
        meta: {
          current_page: 1,
          last_page: 1,
          total: Array.isArray(extractedData) ? extractedData.length : 0,
          per_page: 15
        }
      } as any
    }

    return {
      success: response.success,
      message: response.message,
      error: response.error,
      data: [],
      meta: { current_page: 1, last_page: 1, total: 0 }
    } as any
  }

  async createAnalysis(analysisData: {
    type_analyse: string
    departement: string
  }): Promise<ApiResponse<Analysis>> {
    return this.request("/analyses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(analysisData),
    })
  }

  async updateAnalysis(
    id: number,
    analysisData: {
      type_analyse: string
      departement: string
    },
  ): Promise<ApiResponse<Analysis>> {
    return this.request(`/analyses/${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(analysisData),
    })
  }

  // Profile management
  async getProfile(): Promise<ApiResponse<UserProfile>> {
    return this.request("/user")
  }

  async updateProfile(profileData: Partial<UserProfile>): Promise<ApiResponse<{ user: UserProfile; message: string }>> {
    return this.request("/user/profile", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(profileData),
    })
  }

  async archiveAnalysis(id: number, archived?: boolean): Promise<ApiResponse<Analysis>> {
    if (archived !== undefined) {
      // Toggle to specific state
      return this.request(`/analyses/${id}/archive`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ archived }),
      })
    } else {
      // Just archive (original behavior)
      return this.request(`/analyses/${id}/archive`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
      })
    }
  }

  async restoreAnalysis(id: number): Promise<ApiResponse<Analysis>> {
    return this.request(`/analyses/${id}/restore`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
    })
  }

  async toggleFavoriteAnalysis(id: number): Promise<ApiResponse<Analysis>> {
    return this.request(`/analyses/${id}/favorite`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
    }, true)
  }

  // Medecin dashboard endpoints
  async getMedecinDashboard(skipCache = false): Promise<
    ApiResponse<{
      totalPatients: number
      todayPatients: number
      activeAppointments: number
      currentPatient: Appointment | null
      waitingPatients: Appointment[]
      preparingPatients: Appointment[]
      completedPatients: Appointment[]
      upcomingAppointments: Appointment[]
      statusCounts: {
        waiting: number
        preparing: number
        consulting: number
        completed: number
      }
    }>
  > {
    const response = await this.request("/medecin/dashboard", {}, skipCache) // cache controlled by param

    // Laravel might return data directly or wrapped in a data property
    if (response.success && response.data) {
      const rawData = response.data as any

      // Return the data as-is, let the component handle the structure
      return response as any
    }

    return response as any
  }

  async updateMedecinStatus(appointmentId: number, status: string): Promise<ApiResponse<{ status: string }>> {
    return this.request("/medecin/update-status", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        appointment_id: appointmentId,
        status,
      }),
    })
  }

  async navigatePatient(direction: "next" | "previous"): Promise<ApiResponse<{ appointment: Appointment | null }>> {
    return this.request("/medecin/navigate-patient", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        direction,
      }),
    })
  }

  async returnToConsultation(appointmentId: number): Promise<ApiResponse<{ appointment: Appointment }>> {
    return this.request("/medecin/return-to-consultation", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        appointment_id: appointmentId,
      }),
    })
  }

  async getMedecinAppointmentsByDate(date: string): Promise<ApiResponse<Appointment[]>> {
    return this.request(`/medecin/appointments/${date}`)
  }

  async updateAppointment(
    appointmentId: number,
    appointmentData: {
      appointment_date?: string
      type?: string
      notes?: string
      status?: string
    },
  ): Promise<ApiResponse<Appointment>> {
    return this.request(`/appointments/${appointmentId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(appointmentData),
    })
  }

  async deleteAppointment(appointmentId: number): Promise<ApiResponse<{ message: string }>> {
    return this.request(`/appointments/${appointmentId}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
      },
    })
  }

  async getLastMedicamentsByPatient(patientId: number): Promise<
    ApiResponse<{
      date: string
      medicaments: Array<{
        id: number
        name: string
        dosage: string
        frequence: string
        duree: string
      }>
    }>
  > {
    return this.request(`/patients/${patientId}/last-medicaments`)
  }

  // All non-empty case descriptions of a patient (every appointment), dated —
  // for the cumulative journal view.
  async getPatientCaseHistory(patientId: number): Promise<
    ApiResponse<Array<{ ID_RV: number; date: string; case_description: string }>>
  > {
    return this.request(`/patients/${patientId}/case-history`)
  }

  async getAppointmentCountByDate(date: string): Promise<ApiResponse<{ date: string; count: number }>> {
    return this.request(`/appointments/count/${date}`, {}, true)
  }

  async getDoctorStats(): Promise<ApiResponse<any>> {
    return this.request("/medecin/statistics", {}, true)
  }

  async getStatsRange(): Promise<ApiResponse<{ min_year: number; max_year: number }>> {
    return this.request("/medecin/statistics/range")
  }

  async getChartData(view: 'year' | 'month', target: string): Promise<ApiResponse<Array<{ date: string; count: number; revenue: number; credit: number }>>> {
    const params = new URLSearchParams()
    params.append("view", view)
    params.append("target", target)
    return this.request(`/medecin/statistics/chart-data?${params.toString()}`)
  }

  async getAppointmentsDetail(filters: {
    date_from?: string
    date_to?: string
    status?: string
    type?: string
    search?: string
    sort_by?: "appointment_date" | "payement" | "credit" | "patient_name"
    sort_dir?: "asc" | "desc"
    page?: number
    per_page?: number
  } = {}): Promise<ApiResponse<any>> {
    const params = new URLSearchParams()
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        params.append(key, String(value))
      }
    })

    const endpoint = `/medecin/statistics/appointments-detail?${params.toString()}`
    // Always fetch fresh: filters/pagination change constantly here.
    const cacheKey = `${this.baseURL}${endpoint}`
    requestCache.delete(cacheKey)

    return this.request(endpoint)
  }

  // Settings endpoints
  async getUserSettings(): Promise<ApiResponse<any>> {
    return this.request("/settings", {}, true) // always skip cache for settings
  }

  // ── WhatsApp reminder (Settings -> Rappels WhatsApp) ────────────────────
  // Clinic-wide, so it is not part of /settings (which is per-user).

  /**
   * Stored settings plus the live state: whether the poller runs, whether the
   * credentials exist, and what Meta says about the template. `skipTemplate`
   * avoids the outbound call to Meta when only the stored values are wanted.
   */
  async getWhatsappReminder(skipTemplate = false): Promise<ApiResponse<any>> {
    const qs = skipTemplate ? "?skip_template=1" : ""
    return this.request(`/whatsapp-reminder${qs}`, {}, true)
  }

  async updateWhatsappReminder(settings: any): Promise<ApiResponse<any>> {
    requestCache.delete(`${this.baseURL}/whatsapp-reminder`)
    requestCache.delete(`${this.baseURL}/whatsapp-reminder?skip_template=1`)
    return this.request("/whatsapp-reminder", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    })
  }

  /** Who the next batch would message. Sends nothing. */
  async previewWhatsappReminder(): Promise<ApiResponse<any>> {
    return this.request("/whatsapp-reminder/preview", {}, true)
  }

  /**
   * Submits the wording to Meta for review. This creates a real template on
   * the clinic's WhatsApp Business Account and Meta refuses a second
   * submission of the same name and language, so only call it from an
   * explicit confirmed action.
   */
  async submitWhatsappTemplate(): Promise<ApiResponse<any>> {
    requestCache.delete(`${this.baseURL}/whatsapp-reminder`)
    return this.request("/whatsapp-reminder/template/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    })
  }

  // Past case-description texts, used as the history source for inline auto-suggest
  async getCaseDescriptionSuggestions(): Promise<ApiResponse<string[]>> {
    const response = await this.request<{ success: boolean; data: string[] }>("/case-descriptions/suggestions")
    if (response.success && response.data) {
      return { success: true, data: ((response.data as any).data ?? response.data) as string[] }
    }
    return { success: response.success, message: response.message, error: response.error, data: [] }
  }

  async updateUserSettings(settings: any): Promise<ApiResponse<any>> {
    // Bust cache before sending so the next GET returns fresh data
    const url = `${this.baseURL}/settings`
    requestCache.delete(url)
    return this.request("/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    })
  }

  // User management endpoints (Admin only)
  async getUsers(): Promise<ApiResponse<any>> {
    return this.request("/users", {}, true) // always skip cache — small admin list
  }

  async uploadOrdonnanceBackground(formData: FormData): Promise<ApiResponse<{ url: string }>> {
    return this.post('/settings/upload-background', formData);
  }

  async uploadFactureBackground(formData: FormData): Promise<ApiResponse<{ url: string }>> {
    return this.post('/settings/upload-facture-background', formData);
  }

  async uploadAnalyseBackground(formData: FormData): Promise<ApiResponse<{ url: string }>> {
    return this.post('/settings/upload-analyse-background', formData);
  }

  async uploadCertificateBackground(formData: FormData): Promise<ApiResponse<{ url: string }>> {
    return this.post('/settings/upload-certificate-background', formData);
  }

  async post<T>(endpoint: string, body: any): Promise<ApiResponse<T>> {
    return this.request(endpoint, {
      method: "POST",
      body: body instanceof FormData ? body : JSON.stringify(body),
      headers: body instanceof FormData ? {} : { "Content-Type": "application/json" },
    })
  }

  async put<T>(endpoint: string, body: any): Promise<ApiResponse<T>> {
    return this.request(endpoint, {
      method: "PUT",
      body: body instanceof FormData ? body : JSON.stringify(body),
      headers: body instanceof FormData ? {} : { "Content-Type": "application/json" },
    })
  }

  async createUser(userData: any): Promise<ApiResponse<any>> {
    return this.request("/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(userData),
    })
  }

  async updateUser(id: number, userData: any): Promise<ApiResponse<any>> {
    return this.request(`/users/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(userData),
    })
  }

  async deleteUser(id: number): Promise<ApiResponse<any>> {
    return this.request(`/users/${id}`, {
      method: "DELETE",
    })
  }

  async updateCredit(appointmentId: number, credit: number): Promise<ApiResponse<any>> {
    return this.request("/appointments/update-credit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id_appointment: appointmentId,
        credit: credit,
      }),
    })
  }

  async updateUserPermissions(id: number, permissions: string[]): Promise<ApiResponse<any>> {
    return this.request(`/users/${id}/permissions`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ permissions }),
    })
  }

  // Patient Documents
  async getPatientDocuments(patientId: number): Promise<ApiResponse<PatientDocument[]>> {
    const res = await this.request<any>(`/patients/${patientId}/documents`)
    if (res.success && res.data && res.data.data) {
      return { success: true, data: res.data.data }
    }
    return res as ApiResponse<PatientDocument[]>
  }

  async uploadPatientDocument(patientId: number, file: File, documentType?: string): Promise<ApiResponse<PatientDocument>> {
    const formData = new FormData()
    formData.append("file", file)
    if (documentType) {
      formData.append("document_type", documentType)
    }

    try {
      const response = await fetch(`${API_BASE_URL}/patients/${patientId}/documents`, {
        method: "POST",
        body: formData,
        headers: {
          Accept: "application/json",
        },
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.message || "Impossible de télécharger le document")
      }

      // Extract the document from the data field if it's there
      return {
        success: true,
        data: data.data || data,
        message: data.message,
      }
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : "Upload failed",
      }
    }
  }

  async downloadPatientDocument(patientId: number, documentId: number): Promise<void> {
    const url = `${API_BASE_URL}/patients/${patientId}/documents/${documentId}/download`
    window.open(url, "_blank")
  }

  async deletePatientDocument(patientId: number, documentId: number): Promise<ApiResponse<void>> {
    const res = await this.request<any>(`/patients/${patientId}/documents/${documentId}`, {
      method: "DELETE"
    })
    return {
      success: res.success,
      message: res.message || (res.data && res.data.message),
    }
  }

  // ── Google Drive / Backup ──────────────────────────────────────────────────
  getGoogleOAuthUrl(userId: number): string {
    const origin = typeof window !== "undefined" ? window.location.origin : ""
    // Route through Next.js (/auth/* rewrite → 127.0.0.1:8000) so auth never
    // depends on the 192.168.1.3:8000 portproxy.
    const base = typeof window !== "undefined" ? window.location.origin : "http://192.168.1.3:3000"
    return `${base}/auth/google?user_id=${userId}&origin=${encodeURIComponent(origin)}`
  }

  async listBackups(): Promise<ApiResponse<any>> {
    return this.request("/backup/list")
  }

  async createBackup(password: string): Promise<ApiResponse<any>> {
    return this.request("/backup/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    })
  }

  async restoreBackup(driveFileId: string, password: string): Promise<ApiResponse<any>> {
    return this.request("/backup/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ drive_file_id: driveFileId, password }),
    })
  }

  async deleteBackup(driveFileId: string): Promise<ApiResponse<any>> {
    return this.request(`/backup/${driveFileId}`, { method: "DELETE" })
  }

  // ── Activity log & notifications (admin only) ──────────────────────────────
  async getActivityLogs(params: {
    q?: string
    action?: string
    from?: string
    to?: string
    page?: number
  } = {}): Promise<ApiResponse<any>> {
    const qs = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v))
    })
    const suffix = qs.toString() ? `?${qs.toString()}` : ""
    return this.request(`/activity-logs${suffix}`, {}, true)
  }

  async getNotifications(): Promise<ApiResponse<any>> {
    return this.request("/notifications", {}, true)
  }

  async markNotificationRead(id: number): Promise<ApiResponse<any>> {
    return this.request(`/notifications/${id}/read`, { method: "POST" })
  }

  async markAllNotificationsRead(): Promise<ApiResponse<any>> {
    return this.request("/notifications/read-all", { method: "POST" })
  }

  // Called by layout-wrapper's page guard when it blocks a page the user
  // lacks permission for — the real page API is never called in that case,
  // so this is what makes the attempt show up in the admin's audit log.
  async reportPageAccessDenied(path: string, permission: string): Promise<ApiResponse<any>> {
    return this.request(
      "/security/log-page-access-denied",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, permission }) },
      true,
    )
  }

  /**
   * Download a full local copy of the database and let the user choose where to
   * save it. `format` selects a self-contained SQLite file (.db) or a ZIP of
   * per-table CSVs (.zip). Where supported (Chrome/Edge), the user picks the
   * exact location via the native "Save As" dialog; otherwise it falls back to a
   * regular browser download.
   */
  async exportDatabase(
    format: "db" | "csv"
  ): Promise<{ success: boolean; message?: string; canceled?: boolean; bytes?: number }> {
    const ext = format === "csv" ? "zip" : "db"
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")
    const suggestedName = `mediassist_export_${stamp}.${ext}`
    const mime = format === "csv" ? "application/zip" : "application/octet-stream"

    // 1. Ask the user for a save location FIRST, while we still have the click's
    //    user-activation (required by showSaveFilePicker).
    let handle: any = null
    const picker = (typeof window !== "undefined" && (window as any).showSaveFilePicker) || null
    if (typeof picker === "function") {
      try {
        handle = await picker.call(window, {
          suggestedName,
          types: [
            {
              description: format === "csv" ? "Archive ZIP (CSV)" : "Base de données SQLite",
              accept: { [mime]: [`.${ext}`] },
            },
          ],
        })
      } catch (e: any) {
        if (e?.name === "AbortError") return { success: false, canceled: true }
        handle = null // unsupported / blocked -> fall back to anchor download
      }
    }

    // Picking a location above already CREATED the file, empty. If the download
    // then fails we must say so loudly: an abandoned 0-byte .db sitting on the
    // desktop with today's date on it looks exactly like a successful backup.
    const abandonEmptyFile = async (message: string) => {
      if (handle) {
        try {
          await handle.remove?.()
        } catch {
          return {
            success: false,
            message: `${message} Le fichier « ${suggestedName} » a été créé vide : supprimez-le, ce n'est pas une sauvegarde.`,
          }
        }
      }
      return { success: false, message }
    }

    // 2. Fetch the file (authenticated).
    try {
      const token = getAuthToken()
      const res = await fetch(`${this.baseURL}/backup/export?format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })

      if (!res.ok) {
        const text = await res.text().catch(() => "")
        const reason =
          res.status === 401
            ? "Session expirée, reconnectez-vous."
            : res.status === 403
              ? "Seul un compte médecin peut sauvegarder la base."
              : res.status === 429
                ? "Trop de sauvegardes demandées, patientez une minute."
                : `Erreur ${res.status}: ${text || res.statusText}`
        return await abandonEmptyFile(reason)
      }

      const blob = await res.blob()

      // A 0-byte body is a failed export that answered 200. Saving it would
      // report "Sauvegarde réussie" over an unusable file.
      if (blob.size === 0) {
        return await abandonEmptyFile("Le serveur a renvoyé un fichier vide.")
      }

      // 3. Save it.
      if (handle) {
        const writable = await handle.createWritable()
        await writable.write(blob)
        await writable.close()
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = suggestedName
        document.body.appendChild(a)
        a.click()
        a.remove()
        // NOT revoked here. a.click() only *queues* the download; the browser
        // reads the blob afterwards, so revoking in this same tick races it and
        // the export arrives truncated or as "Échec - Erreur réseau" while this
        // function still returns success. 10 MB of database made that race easy
        // to lose. The URL is released once the read can no longer be pending.
        setTimeout(() => URL.revokeObjectURL(url), 120_000)
      }

      return { success: true, bytes: blob.size }
    } catch (e) {
      return await abandonEmptyFile(e instanceof Error ? e.message : "Échec de l'export.")
    }
  }
}

export const apiClient = new ApiClient(API_BASE_URL)
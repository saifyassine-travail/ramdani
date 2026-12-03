"use client"

import type React from "react"
import { useToast } from "@/hooks/use-toast"
import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import { useParams, useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "../../../components/ui/card"
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "../../../components/ui/resizable"
import { Button } from "../../../components/ui/button"
import { Input } from "../../../components/ui/input"
import { Textarea } from "../../../components/ui/textarea"
import { AutocompleteTextarea } from "../../../components/autocomplete-textarea"
import { COMMON_CASE_PHRASES } from "../../../lib/case-suggestions"
import { Badge } from "../../../components/ui/badge"
import { Checkbox } from "../../../components/ui/checkbox"
import { Popover, PopoverTrigger, PopoverContent } from "../../../components/ui/popover"
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "../../../components/ui/command"
import {
  Calendar,
  Clock,
  User,
  FileText,
  Pill as Pills,
  Flag as Flask,
  Save,
  Plus,
  Trash2,
  History,
  Printer as Print,
  Edit3,
  Loader2,
  ChevronsUpDown,
  Check,
  Stethoscope,
  Search,
  Star,
  Receipt,
  ArrowLeftRight,
} from "lucide-react"
import { cn, formatName } from "../../../lib/utils"
import { apiClient, resolveDocumentBackgroundUrl, type Appointment, type Medicament, type Analysis } from "../../../lib/api"
import OrdonnancePrintPreview from "../../../components/ordonnance-print-preview"
import MedicamentEquivalentsDialog from "../../../components/medicament-equivalents-dialog"
import FacturePrintPreview from "../../../components/facture-print-preview"
import { formatGlobalDate } from "../../../lib/format-date"
import {
  TIME_ORDER,
  MEAL_TIMINGS,
  DOSE_UNITS,
  isInjType,
  parseMedFrequence,
  buildMedFrequence,
  parseMealTiming,
  buildMealTiming,
  getMedTypeLabel,
  normalizeDoseInput,
  resolveDoseUnit,
  printableDuration,
  getMedicationHTML as formatMedicationHTML,
  escapeHtml,
} from "../../../lib/ordonnance-format"

interface MedicationForm {
  ID_Medicament: number | string
  name?: string
  type?: string
  type_category?: string
  /** True when the doctor typed a drug that isn't in the catalog. */
  custom?: boolean
  pivot: {
    dosage: string
    frequence: string
    duree: string
    /** Dose unit the doctor picked (cp, UI, ml…); "" = derived from the form. */
    unite?: string
  }
}

interface AnalysisForm {
  ID_Analyse: number | string
  name: string
}

interface LastAppointmentData {
  date: string
  medicaments: Array<{
    id: number
    name: string
    type?: string
    type_category?: string
    dosage?: string
    frequence?: string
    duree?: string
    unite?: string
  }>
  analyses: Array<{
    id: number
    name: string
  }>
  case_description?: string
  weight?: string | number | null
  tall?: string | number | null
  temperature?: string | number | null
  pulse?: string | number | null
  blood_pressure?: string | null
  custom_measures_values?: any
}

// ── Posology helpers ────────────────────────────────────────────────────────
// All posology parsing and ordonnance formatting lives in lib/ordonnance-format,
// shared with the standalone ordonnance page and the patient-file quick print.
// This page used to carry its own copy, which drifted from the others.
/**
 * Une ligne d'ordonnance encore vide — celle qui attend le médicament suivant
 * — ne doit ni s'imprimer ni s'enregistrer.
 */
const isFilledMed = (m: MedicationForm): boolean =>
  Boolean(m.ID_Medicament) || Boolean((m.name || "").trim())

function getMedicationHTML(med: MedicationForm, index: number): string {
  return formatMedicationHTML(med, index)
}

export default function AppointmentDetailsPage() {
  const params = useParams()
  const router = useRouter()
  const { toast } = useToast()
  const appointmentId = params.id as string

  const hasFetchedRef = useRef(false)
  // Last duration unit (jours/mois) per ordonnance line. The unit lives inside
  // the duree string ("3 mois"), so emptying the number used to lose it and
  // retyping silently switched "mois" to "jours" — "2 mois" printed "2 jours".
  const dureeUnitMemo = useRef<Record<string, string>>({})
  const isLoadingRef = useRef(false)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [autoSaving, setAutoSaving] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [appointment, setAppointment] = useState<Appointment | null>(null)
  const [lastAppointment, setLastAppointment] = useState<LastAppointmentData | null>(null)
  const [availableMedicaments, setAvailableMedicaments] = useState<Medicament[]>([])
  const [availableAnalyses, setAvailableAnalyses] = useState<Analysis[]>([])
  // Équivalents : la ligne d'ordonnance dont on inspecte les substituts.
  const [equivalentsTarget, setEquivalentsTarget] = useState<{
    index: number
    id: number
    name: string
  } | null>(null)
  // Recherche par DCI / matière première : le catalogue envoyé avec le
  // rendez-vous ne porte que les noms (sinon ~5000 compositions à chaque
  // ouverture), donc la recherche par molécule passe par le serveur.
  const [dciMatchIds, setDciMatchIds] = useState<Set<string>>(new Set())
  const [dciSearching, setDciSearching] = useState(false)

  // Settings Configuration for visibility
  const [showPrintPreview, setShowPrintPreview] = useState(false)
  const [showAnalysePreview, setShowAnalysePreview] = useState(false)
  const [showFacturePreview, setShowFacturePreview] = useState(false)
  const [caseConfig, setCaseConfig] = useState({
    show_weight: true,
    show_height: true,
    show_pulse: true,
    show_temperature: true,
    show_pressure: true,
    show_glycemia: true,
    show_ddr: true,
    case_autosuggest: true,
    case_description_cumulative: false,
    default_consultation_price: 250,
    default_control_price: 0,
    custom_measures: [] as any[],
    medical_acts: null as Array<{ name: string; price: number }> | null,
  })

  // In cumulative mode, all of the patient's past dated case descriptions.
  const [caseHistory, setCaseHistory] = useState<Array<{ ID_RV: number; date: string; case_description: string }>>([])
  // History from OTHER appointments (the current one is edited in the field below).
  const priorCaseHistory = useMemo(
    () => caseHistory.filter((e) => e.ID_RV !== Number(appointmentId)),
    [caseHistory, appointmentId],
  )

  // History source for the case-description inline auto-suggest
  const [pastCaseDescriptions, setPastCaseDescriptions] = useState<string[]>([])

  // Fetch settings on mount
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const response = await apiClient.getUserSettings()
        if (response.success) {
          const settingsData = response.data.data ? response.data.data : response.data;

          let parsedMeasures = [];
          if (settingsData.custom_measures) {
            try {
              parsedMeasures = typeof settingsData.custom_measures === 'string'
                ? JSON.parse(settingsData.custom_measures)
                : settingsData.custom_measures;
            } catch (e) {
              console.error("Failed to parse custom measures:", e);
            }
          }

          setCaseConfig({
            show_weight: settingsData.show_weight ?? true,
            show_height: settingsData.show_height ?? true,
            show_pulse: settingsData.show_pulse ?? true,
            show_temperature: settingsData.show_temperature ?? true,
            show_pressure: settingsData.show_pressure ?? true,
            show_glycemia: settingsData.show_glycemia ?? true,
            show_ddr: settingsData.show_ddr ?? true,
            case_autosuggest: settingsData.case_autosuggest ?? true,
            case_description_cumulative: settingsData.case_description_cumulative ?? false,
            default_consultation_price: settingsData.default_consultation_price ?? 250,
            default_control_price: settingsData.default_control_price ?? 0,
            custom_measures: parsedMeasures,
            medical_acts: (() => {
              try {
                const raw = settingsData.medical_acts
                const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
                return Array.isArray(parsed) && parsed.length > 0 ? parsed : null
              } catch { return null }
            })(),
            ordonnance_background: resolveDocumentBackgroundUrl(settingsData.ordonnance_background),
            ordonnance_layout: typeof settingsData.ordonnance_layout === 'string'
              ? JSON.parse(settingsData.ordonnance_layout)
              : settingsData.ordonnance_layout || null,
            analyse_background: resolveDocumentBackgroundUrl(settingsData.analyse_background),
            analyse_layout: (() => {
              try {
                return typeof settingsData.analyse_layout === 'string'
                  ? JSON.parse(settingsData.analyse_layout)
                  : settingsData.analyse_layout || null
              } catch { return null }
            })(),
            facture_background: resolveDocumentBackgroundUrl(settingsData.facture_background),
            facture_layout: typeof settingsData.facture_layout === 'string'
              ? JSON.parse(settingsData.facture_layout)
              : settingsData.facture_layout || null,
            practice_name: settingsData.practice_name || null,
            specialization: settingsData.specialization || null,
            address: settingsData.address || null,
            phone: settingsData.phone || null,
            practice_city: settingsData.practice_city || null,
          })
        }
      } catch (error) {
        console.error("Error loading settings:", error)
      }
    }
    loadSettings()
  }, [])

  // Load the doctor's past case descriptions for the auto-suggest history
  useEffect(() => {
    apiClient
      .getCaseDescriptionSuggestions()
      .then((res) => {
        if (res.success && Array.isArray(res.data)) setPastCaseDescriptions(res.data)
      })
      .catch(() => {})
  }, [])

  // Cumulative mode: load every past case description of this patient so the
  // full dated history is shown above the day's entry.
  useEffect(() => {
    if (!caseConfig.case_description_cumulative) return
    const patientId = (appointment as any)?.patient?.ID_patient ?? (appointment as any)?.ID_patient
    if (!patientId) return
    let active = true
    apiClient
      .getPatientCaseHistory(Number(patientId))
      .then((res: any) => {
        const list = res?.data?.data ?? res?.data ?? []
        if (active && Array.isArray(list)) setCaseHistory(list)
      })
      .catch(() => {})
    return () => { active = false }
  }, [caseConfig.case_description_cumulative, appointment])

  // History first, common phrases as fallback
  const caseSuggestions = useMemo(
    () => [...pastCaseDescriptions, ...COMMON_CASE_PHRASES],
    [pastCaseDescriptions],
  )

  const [caseDescription, setCaseDescription] = useState("")
  const [diagnostic, setDiagnostic] = useState("")
  // One RDV can hold several independent ordonnances; each is its own med list.
  const [ordonnancesAll, setOrdonnancesAll] = useState<MedicationForm[][]>([[]])
  const [activeOrd, setActiveOrd] = useState(0)
  const activeOrdRef = useRef(0)
  useEffect(() => { activeOrdRef.current = activeOrd }, [activeOrd])
  // The medications of the ordonnance currently being edited/printed.
  const medications = ordonnancesAll[activeOrd] ?? []
  // Existing handlers call setMedications(...) — route them to the active ordonnance
  // (via a ref so this keeps a stable identity for the memoized handlers).
  const setMedications = useCallback(
    (updater: MedicationForm[] | ((prev: MedicationForm[]) => MedicationForm[])) => {
      const idx = activeOrdRef.current
      setOrdonnancesAll((prev) => {
        const copy = [...prev]
        const cur = copy[idx] ?? []
        copy[idx] = typeof updater === "function" ? (updater as any)(cur) : updater
        return copy
      })
    },
    [],
  )
  // One RDV can hold several independent analysis requests; each is its own list.
  const [analysesAll, setAnalysesAll] = useState<AnalysisForm[][]>([[]])
  const [activeAnalyse, setActiveAnalyse] = useState(0)
  const activeAnalyseRef = useRef(0)
  useEffect(() => { activeAnalyseRef.current = activeAnalyse }, [activeAnalyse])
  const analyses = analysesAll[activeAnalyse] ?? []
  const setAnalyses = useCallback(
    (updater: AnalysisForm[] | ((prev: AnalysisForm[]) => AnalysisForm[])) => {
      const idx = activeAnalyseRef.current
      setAnalysesAll((prev) => {
        const copy = [...prev]
        const cur = copy[idx] ?? []
        copy[idx] = typeof updater === "function" ? (updater as any)(cur) : updater
        return copy
      })
    },
    [],
  )
  const [openMedicationDropdown, setOpenMedicationDropdown] = useState<number | null>(null)
  const [medicationSearchQuery, setMedicationSearchQuery] = useState("")
  const [editingMedNameIndex, setEditingMedNameIndex] = useState<number | null>(null)
  const [analysisSearchQuery, setAnalysisSearchQuery] = useState("")

  const [vitalSigns, setVitalSigns] = useState({
    weight: "",
    pulse: "",
    temperature: "",
    blood_pressure: "",
    tall: "",
    notes: "",
    custom_measures_values: {} as Record<string, string>,
  })
  const [ddr, setDdr] = useState<string>("")

  // Medical Acts List
  const medicalActs = useMemo(() => {
    // Use personalized list from settings if available
    if (caseConfig.medical_acts && caseConfig.medical_acts.length > 0) {
      return caseConfig.medical_acts.map((act) => ({
        name: act.name,
        price: act.name === "Consultation"
          ? caseConfig.default_consultation_price
          : act.name === "Contrôle"
          ? caseConfig.default_control_price
          : act.price,
      }))
    }
    // Fallback to defaults
    return [
      { name: "Consultation", price: caseConfig.default_consultation_price },
      { name: "Contrôle",     price: caseConfig.default_control_price },
      { name: "Aspiration",          price: 2000 },
      { name: "CG",                  price: 0 },
      { name: "Échographie pelvienne", price: 400 },
      { name: "Scopie",              price: 300 },
      { name: "Hysteroscopie (hscp)", price: 1500 },
      { name: "Vaginisme",           price: 400 },
      { name: "Biopsie du sein",     price: 700 },
      { name: "Biopsie du col",      price: 700 },
      { name: "Polype",              price: 500 },
      { name: "Stérilet au cuivre",  price: 800 },
      { name: "Stérilet hormonal",   price: 500 },
      { name: "Échographie mammaire", price: 400 },
      { name: "Insémination",        price: 1000 },
    ]
  }, [caseConfig.medical_acts, caseConfig.default_consultation_price, caseConfig.default_control_price])

  const [selectedActs, setSelectedActs] = useState<string[]>([])
  // Per-act price for THIS appointment (overrides the catalog price). The paid
  // amount is the sum of these — the doctor edits act prices, not a paid field.
  const [actPrices, setActPrices] = useState<Record<string, number>>({})
  const [totalActsPrice, setTotalActsPrice] = useState(0)
  const [savingPayment, setSavingPayment] = useState(false)
  const [savingFreeConsultation, setSavingFreeConsultation] = useState(false)

  // Effective price of an act: the per-appointment override, else the catalog price.
  const actPriceOf = useCallback(
    (name: string) => actPrices[name] ?? (medicalActs.find((a) => a.name === name)?.price ?? 0),
    [actPrices, medicalActs],
  )

  useEffect(() => {
    // If appointment type is "Contrôle", ensure "Consultation" is not selected 
    // or handled appropriately.
    // The user said "if its control disable it". 
    // We can interpret this as: if appointment.type is "Contrôle", 
    // disable the "Consultation" option or remove it from calculation.

    if (appointment?.type === "Contrôle" && selectedActs.includes("Consultation")) {
      setSelectedActs(prev => prev.filter(a => a !== "Consultation"))
    }

    // "Consultation gratuite" forces the displayed/paid total to 0 without
    // touching the underlying act prices, so un-checking it later restores
    // the real amounts automatically.
    const rawTotal = selectedActs.reduce((sum, actName) => sum + actPriceOf(actName), 0)
    setTotalActsPrice(appointment?.is_free_consultation ? 0 : rawTotal)
  }, [selectedActs, actPrices, appointment?.type, appointment?.is_free_consultation, actPriceOf])

  // Persist the selected acts + the paid amount. Replaces the old "Appliquer"
  // button: it's called immediately when an act is toggled and when the doctor
  // finishes editing the payment field, so no explicit apply step is needed.
  // Persist the selected acts (with their per-appointment prices). The paid amount
  // is the sum of the act prices — there is no separate paid field to edit.
  const persistActsAndPayment = useCallback(
    async (acts: string[], prices: Record<string, number>) => {
      const actObjects = acts.map((name) => ({
        name,
        price: prices[name] ?? (medicalActs.find((a) => a.name === name)?.price ?? 0),
      }))
      const total = actObjects.reduce((sum, a) => sum + (Number(a.price) || 0), 0)
      try {
        setSavingPayment(true)
        await apiClient.updatePrice(Number(appointmentId), total, actObjects)
        // Keep the local appointment in sync so the facture reflects the amount.
        setAppointment((prev) => (prev ? { ...prev, payement: total } : prev))
      } catch (e) {
        toast({
          title: "Erreur",
          description: "Impossible d'enregistrer le paiement",
          variant: "destructive",
        })
      } finally {
        setSavingPayment(false)
      }
    },
    [appointmentId, medicalActs, toast],
  )

  const handleToggleFreeConsultation = useCallback(async () => {
    if (!appointment) return
    const previous = !!appointment.is_free_consultation
    const previousPayement = appointment.payement
    // Optimistic local update, same pattern as the act toggle above.
    setAppointment((prev) => (prev ? { ...prev, is_free_consultation: !previous } : prev))
    try {
      setSavingFreeConsultation(true)
      // The backend owns backing up / restoring the real amount (it isn't
      // necessarily derivable from the currently-selected acts — payement
      // can be set without acts, e.g. via the completion modal), so just
      // trust its response rather than recomputing anything client-side.
      const response = await apiClient.toggleFreeConsultation(Number(appointmentId))
      if (response.success && response.data) {
        const { is_free_consultation, payement } = response.data as any
        setAppointment((prev) => (prev ? { ...prev, is_free_consultation: !!is_free_consultation, payement } : prev))
      }
    } catch (e) {
      // Revert on failure.
      setAppointment((prev) => (prev ? { ...prev, is_free_consultation: previous, payement: previousPayement } : prev))
      toast({
        title: "Erreur",
        description: "Impossible de mettre à jour la consultation gratuite",
        variant: "destructive",
      })
    } finally {
      setSavingFreeConsultation(false)
    }
  }, [appointment, appointmentId, toast])

  const handleActToggle = (actName: string) => {
    if (appointment?.type === "Contrôle" && actName === "Consultation") {
      toast({
        title: "Action non autorisée",
        description: "La consultation est gratuite pour un contrôle.",
        variant: "destructive"
      })
      return
    }

    const isSelected = selectedActs.includes(actName)
    const newActs = isSelected
      ? selectedActs.filter((a) => a !== actName)
      : [...selectedActs, actName]
    const newPrices = { ...actPrices }
    if (isSelected) {
      delete newPrices[actName]
    } else if (newPrices[actName] == null) {
      // Seed the editable price from the catalog when first selected.
      newPrices[actName] = medicalActs.find((a) => a.name === actName)?.price ?? 0
    }

    setSelectedActs(newActs)
    setActPrices(newPrices)
    persistActsAndPayment(newActs, newPrices)
  }

  // Edit an act's price for this appointment (live) …
  const handleActPriceChange = (name: string, value: string) => {
    const price = value.trim() === "" ? 0 : Math.max(0, Math.round(Number(value)) || 0)
    setActPrices((prev) => ({ ...prev, [name]: price }))
  }

  // … and persist when the doctor leaves the field.
  const handleActPriceBlur = () => {
    persistActsAndPayment(selectedActs, actPrices)
  }

  const handlePrintOrdonnance = () => {
    try {
      const layout = (caseConfig as any).ordonnance_layout
      const background = (caseConfig as any).ordonnance_background

      // Create a print window
      const printWindow = window.open("", "_blank")
      if (!printWindow) {
        toast({
          title: "Erreur",
          description: "Impossible d'ouvrir la fenêtre d'impression",
        })
        return
      }

      const patientName = escapeHtml(appointment?.patient?.last_name && appointment?.patient?.first_name
        ? formatName(appointment.patient.first_name, appointment.patient.last_name)
        : appointment?.patient?.name || "Patient")

      const dateStr = new Date(appointment?.appointment_date || Date.now()).toLocaleDateString("fr-FR", {
        day: "numeric",
        month: "long",
        year: "numeric"
      })

      // Helper to resolve the short pharmaceutical form label
      const getMedTypeLabel = (med: MedicationForm): string => {
        const cat = (med.type_category || '').toLowerCase()
        const raw = (med.type || '').toLowerCase()
        const src = cat || raw
        if (!src) {
          // fallback: extract from name after last comma
          const afterComma = (med.name || '').split(',').pop()?.trim().toLowerCase() || ''
          if (afterComma.includes('comprim')) return 'cp'
          if (afterComma.includes('sirop')) return 'sirop'
          if (afterComma.includes('gélule') || afterComma.includes('gelule') || afterComma.includes('capsule')) return 'gél'
          if (afterComma.includes('gel')) return 'fois'
          if (afterComma.includes('inject') || afterComma.includes('solution inj')) return 'inj'
          return afterComma.split(' ')[0] || 'cp'
        }
        if (src.includes('comprim')) return 'cp'
        if (src.includes('sirop')) return 'sirop'
        if (src.includes('gelule') || src.includes('gélule') || src.includes('capsule')) return 'gél'
        if (src.includes('gel')) return 'fois'
        if (src.includes('suspension injectable')) return 'susp inj'
        if (src.includes('injectable') || src.includes('injection')) return 'inj'
        if (src.includes('perfusion')) return 'perf'
        if (src.includes('solution')) return 'sol'
        if (src.includes('suspension')) return 'susp'
        if (src.includes('sachet')) return 'sachet'
        if (src.includes('creme') || src.includes('crème') || src.includes('pommade')) return 'crème'
        if (src.includes('spray') || src.includes('aerosol') || src.includes('aérosol')) return 'spray'
        if (src.includes('suppositoire')) return 'supp'
        if (src.includes('goutte') || src.includes('collyre')) return 'gouttes'
        if (src.includes('patch')) return 'patch'
        if (src.includes('poudre')) return 'pdr'
        if (src.includes('lotion')) return 'lotion'
        return cat.split(' ')[0] || raw.split(' ')[0] || 'cp'
      }

      // The shared formatter, so this print matches every other print path.
      // This was a third, inline copy of the code that cut names at the first
      // comma — dropping "0,5 %" to "0" and discarding the doctor's edits.
      const getMedicationHTML = (med: MedicationForm, index: number) => formatMedicationHTML(med, index)

      let ordonnanceHTML = ""

      if (layout) {
        // CUSTOM LAYOUT LOGIC with Percentage coordinates and Paper Size
        const elements = layout as any
        const paper = layout.paper || { width: 210, height: 297, type: 'A4' }

        // Positioned elements. Vertical positions are converted to mm (not %) so
        // they stay put once the sheet grows past one page. The medication list
        // flows inside a table whose repeating header reserves the top zone on
        // EVERY page, so an overflowing list continues on page 2 below the
        // letterhead instead of being clipped.
        const pn = elements.patient_name || {}
        const dt = elements.date || {}
        const md = elements.medications || {}
        const md2 = elements.medications_page2 || {}
        const pnTop = (((pn.y ?? 0) / 100) * paper.height).toFixed(2)
        const dtTop = (((dt.y ?? 0) / 100) * paper.height).toFixed(2)
        const mdTop = (((md.y ?? 0) / 100) * paper.height).toFixed(2)
        // Where the list resumes on page 2+; defaults to the page-1 start.
        const page2Top = (((md2.y ?? md.y ?? 0) / 100) * paper.height).toFixed(2)
        const page2Left = md2.x ?? md.x ?? 0
        const page2Width = 100 - (md2.x ?? md.x ?? 0) - 5
        const mdLeft = md.x ?? 0
        const mdWidth = 100 - (md.x ?? 0) - 5
        const pnFont = ((pn.fontSize ?? 18) * paper.width / 600).toFixed(2)
        const dtFont = ((dt.fontSize ?? 16) * paper.width / 600).toFixed(2)
        const mdFont = ((md.fontSize ?? 16) * paper.width / 600).toFixed(2)

        ordonnanceHTML = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Ordonnance - ${patientName}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    @page {
      size: ${paper.width}mm ${paper.height}mm;
      margin: 0;
    }
    body { font-family: Arial, sans-serif; width: ${paper.width}mm; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    /* Full-bleed letterhead, repeated on every page. */
    .page-bg {
      position: fixed; top: 0; left: 0;
      width: ${paper.width}mm; height: ${paper.height}mm;
      background-image: ${background ? `url('${background}')` : 'none'};
      background-size: cover; background-repeat: no-repeat; background-position: center;
      z-index: -1;
    }
    .element { position: absolute; transform: translate(0, -50%); }
    /* Medication list starts below the letterhead header; a script inserts page
       breaks so each overflow page also starts below the header. */
    #meds { margin-top: ${mdTop}mm; font-size: ${mdFont}mm; line-height: 1.5; }
    #meds > div { margin-left: ${mdLeft}%; width: ${mdWidth}%; break-inside: avoid; page-break-inside: avoid; }
    @media screen {
      body { background: #eee; }
      .page-bg { position: absolute; }
    }
  </style>
</head>
<body>
  ${background ? '<div class="page-bg"></div>' : ''}
  ${pn.hidden ? '' : `<div class="element" style="left: ${pn.x}%; top: ${pnTop}mm; font-size: ${pnFont}mm; white-space: nowrap;">${patientName}</div>`}
  ${dt.hidden ? '' : `<div class="element" style="left: ${dt.x}%; top: ${dtTop}mm; font-size: ${dtFont}mm; white-space: nowrap;">${dateStr}</div>`}
  ${md.hidden ? '' : `<div id="meds">${medications.filter(isFilledMed).map((m, i) => getMedicationHTML(m, i)).join('')}</div>`}
  <script>
    (function(){
      function paginate(){
        var mmToPx = 96/25.4, pageH = ${paper.height}*mmToPx, header = ${page2Top}*mmToPx, safety = 2;
        var footer = Math.min(header * 0.5, 20 * mmToPx);
        var p2Left = '${page2Left}%', p2W = '${page2Width}%';
        var box = document.getElementById('meds'); if(!box) return;
        var blocks = [].slice.call(box.children), pageIndex = 0;
        for(var i=0;i<blocks.length;i++){
          var b = blocks[i]; if(b.className === 'pgspacer') continue;
          var pageBottom = (pageIndex+1)*pageH, top = b.offsetTop, bottom = top + b.offsetHeight;
          if(bottom > pageBottom - footer - safety){
            var gap = (pageBottom - top) + header;
            var sp = document.createElement('div'); sp.className='pgspacer'; sp.style.height = gap+'px'; sp.style.width='1px';
            sp.style.breakInside='auto'; sp.style.pageBreakInside='auto';
            box.insertBefore(sp, b); pageIndex++;
          }
          if(pageIndex >= 1){ b.style.marginLeft = p2Left; b.style.width = p2W; }
        }
      }
      window.onload = () => { paginate(); setTimeout(() => window.print(), 300); };
    })();
  </script>
</body>
</html>`
      } else {
        // FALLBACK: simple list layout
        ordonnanceHTML = `
<!DOCTYPE html>
<html>
  <head>
    <meta charset="UTF-8">
    <title>Ordonnance - ${patientName}</title>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body { font-family: Arial, sans-serif; padding: 2cm; }
      .header { text-align: right; margin-bottom: 1cm; font-size: 0.95rem; color: #555; }
      .patient-info { margin-bottom: 1cm; font-size: 1.1rem; font-weight: bold; }
      .meds-title { font-weight: bold; text-decoration: underline; margin-bottom: 0.5cm; }
      .medication-list { display: flex; flex-direction: column; gap: 12px; }
      .med-item { line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="header">${dateStr}</div>
    <div class="patient-info">${patientName}</div>
    <div class="meds-title">Ordonnance</div>
    <div class="medication-list">
      ${medications.filter(isFilledMed).map((m, i) => getMedicationHTML(m, i)).join('')}
    </div>
    <script>window.onload = () => setTimeout(() => window.print(), 500);</script>
  </body>
</html>`
      }

      printWindow.document.write(ordonnanceHTML)
      printWindow.document.close()

      setTimeout(() => { printWindow.print() }, 250)
    } catch (error) {
      console.error("[v0] Error printing ordonnance:", error)
      toast({ title: "Erreur", description: "Erreur lors de l'impression de l'ordonnance" })
    }
  }

  // Recherche par DCI / matière première. La liste locale ne contient que les
  // noms : dès 3 caractères on interroge /medicaments/search, qui cherche aussi
  // dans la composition et le dosage, et on fusionne ses lignes dans le
  // catalogue en mémoire (avec leur composition, pour l'afficher sous le nom).
  useEffect(() => {
    const q = medicationSearchQuery.trim()
    if (q.length < 3) {
      setDciSearching(false)
      setDciMatchIds(new Set())
      return
    }
    let cancelled = false
    setDciSearching(true)
    const timer = setTimeout(async () => {
      try {
        const res = await apiClient.searchMedicaments(q)
        if (cancelled) return
        const rows = (res.data || []).filter((m: any) => m && !m.archived)
        if (rows.length) {
          setAvailableMedicaments((prev) => {
            const byId = new Map(prev.map((m) => [m.ID_Medicament.toString(), m]))
            rows.forEach((r: Medicament) => {
              const key = r.ID_Medicament.toString()
              byId.set(key, { ...(byId.get(key) || {}), ...r })
            })
            return Array.from(byId.values())
          })
        }
        const lower = q.toLowerCase()
        setDciMatchIds(
          new Set(
            rows
              .filter((m: Medicament) => !m.name.toLowerCase().includes(lower))
              .map((m: Medicament) => m.ID_Medicament.toString()),
          ),
        )
      } catch {
        // une recherche DCI qui échoue ne doit pas casser la liste locale
      } finally {
        if (!cancelled) setDciSearching(false)
      }
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [medicationSearchQuery])

  const filteredMedicaments = useMemo(() => {
    // Archived medicaments must not be selectable in a new ordonnance.
    const activeMedicaments = availableMedicaments.filter((m) => !(m as any).archived)
    const uniqueMedicaments = Array.from(
      new Map(activeMedicaments.map((m) => [m.name.toLowerCase(), m])).values()
    )

    let list = uniqueMedicaments
    const query = medicationSearchQuery.toLowerCase()
    if (medicationSearchQuery) {
      // nom, mais aussi DCI / matière première et dosage (renvoyés par la
      // recherche serveur) : « paracétamol » doit sortir DOLIPRANE & co.
      list = uniqueMedicaments.filter(
        (m) =>
          m.name.toLowerCase().includes(query) ||
          (m.composition || "").toLowerCase().includes(query) ||
          (m.dosage || "").toLowerCase().includes(query),
      )
    }
    return [...list].sort((a, b) => {
      // les correspondances sur le nom d'abord, puis les favoris
      if (query) {
        const aName = a.name.toLowerCase().includes(query) ? 1 : 0
        const bName = b.name.toLowerCase().includes(query) ? 1 : 0
        if (aName !== bName) return bName - aName
      }
      const aFav = a.is_favorite ? 1 : 0
      const bFav = b.is_favorite ? 1 : 0
      return bFav - aFav
    })
  }, [availableMedicaments, medicationSearchQuery])

  const sortedFilteredAnalyses = useMemo(() => {
    const selectedIds = new Set(analyses.map(a => a.ID_Analyse.toString()))
    let list = availableAnalyses.filter(a => !a.archived)
    if (analysisSearchQuery) {
      const q = analysisSearchQuery.toLowerCase()
      list = list.filter(a => a.type_analyse.toLowerCase().includes(q))
    }
    return [...list].sort((a, b) => {
      const aSelected = selectedIds.has(a.ID_Analyse.toString())
      const bSelected = selectedIds.has(b.ID_Analyse.toString())
      if (aSelected && !bSelected) return -1
      if (!aSelected && bSelected) return 1
      // Among non-selected: favorites first
      const aFav = a.is_favorite ? 1 : 0
      const bFav = b.is_favorite ? 1 : 0
      if (bFav !== aFav) return bFav - aFav
      return a.type_analyse.localeCompare(b.type_analyse)
    })
  }, [availableAnalyses, analyses, analysisSearchQuery])


  const handlePrintAnalyses = useCallback(() => {
    try {
      const printWindow = window.open("", "_blank")
      if (!printWindow) {
        toast({ title: "Erreur", description: "Impossible d'ouvrir la fenêtre d'impression" })
        return
      }

      // Use the dedicated analyses layout if configured, else fall back to the ordonnance one.
      const layout = (caseConfig as any).analyse_layout || (caseConfig as any).ordonnance_layout
      const background = (caseConfig as any).analyse_background || (caseConfig as any).ordonnance_background

      const patientName = escapeHtml(appointment?.patient?.last_name && appointment?.patient?.first_name
        ? formatName(appointment.patient.first_name, appointment.patient.last_name)
        : appointment?.patient?.name || "Patient")

      let analysesHTML = ""

      if (layout) {
        const elements = layout as any
        const paper = layout.paper || { width: 210, height: 297, type: 'A4' }

        analysesHTML = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Demandes d'Analyses - ${patientName}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    @page { size: ${paper.width}mm ${paper.height}mm; margin: 0; }
    body { font-family: Arial, sans-serif; width: ${paper.width}mm; height: ${paper.height}mm; overflow: hidden; }
    .page {
      position: relative; width: 100%; height: 100%;
      background-image: ${background ? `url('${background}')` : 'none'};
      background-size: cover; background-repeat: no-repeat; background-position: center;
    }
    .element { position: absolute; transform: translate(0, -50%); }
    .list-container { display: flex; flex-direction: column; transform: none; }
    @media screen {
      body { background: #eee; display: flex; justify-content: center; padding: 20px; height: auto; overflow: auto; }
      .page { background-color: white; box-shadow: 0 0 10px rgba(0,0,0,0.1); width: ${paper.width}mm; height: ${paper.height}mm; }
    }
  </style>
</head>
<body>
  <div class="page">
    <div class="element" style="left: ${elements.patient_name?.x}%; top: ${elements.patient_name?.y}%; font-size: ${((elements.patient_name?.fontSize ?? 18) * paper.width / 600).toFixed(2)}mm; white-space: nowrap;">
      ${patientName}
    </div>
    <div class="element list-container" style="left: ${elements.medications?.x}%; top: ${elements.medications?.y}%; font-size: ${((elements.medications?.fontSize ?? 16) * paper.width / 600).toFixed(2)}mm; line-height: 1.8; width: ${100 - (elements.medications?.x || 0) - 5}%">
      <div style="font-weight: bold; margin-bottom: 6px; border-bottom: 1px solid #000; padding-bottom: 4px;">Prière de faire SVP</div>
      ${analyses.length > 0
          ? analyses.map(a => `<div style="margin-bottom: 6px;">• ${escapeHtml(a.name || "Analyse")}</div>`).join('')
          : '<div style="color:#999;">Aucune analyse demandée</div>'
        }
    </div>
  </div>
  <script>window.onload = () => setTimeout(() => window.print(), 500);</script>
</body>
</html>`
      } else {
        // Fallback: plain layout with pt units
        analysesHTML = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Demandes d'Analyses</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: Arial, sans-serif; padding: 40px; }
    .header { display: flex; justify-content: space-between; margin-bottom: 30px; }
    .patient { font-size: 14pt; font-weight: bold; }
    .date { font-size: 11pt; color: #555; }
    .analysis-list { display: flex; flex-direction: column; gap: 12px; margin-top: 20px; }
    .analysis-item { font-size: 12pt; font-weight: bold; }
  </style>
</head>
<body>
  <div class="header">
    <div class="patient">${patientName}</div>
  </div>
  <div class="faire-svp" style="font-size: 13pt; font-weight: bold; border-bottom: 1px solid #000; padding-bottom: 6px; margin-bottom: 6px;">Prière de faire SVP</div>
  <div class="analysis-list">
    ${analyses.length > 0
        ? analyses.map(a => `<div class="analysis-item">• ${escapeHtml(a.name || "Analyse")}</div>`).join("")
        : '<div style="color:#999;">Aucune analyse demandée</div>'
      }
  </div>
  <script>window.onload = () => setTimeout(() => window.print(), 250);</script>
</body>
</html>`
      }

      printWindow.document.write(analysesHTML)
      printWindow.document.close()
    } catch (error) {
      console.error("[v0] Error printing analyses:", error)
      toast({ title: "Erreur", description: "Erreur lors de l'impression des analyses" })
    }
  }, [analyses, caseConfig, appointment, toast])

  useEffect(() => {
    if (hasFetchedRef.current || isLoadingRef.current) {
      return
    }

    const fetchData = async () => {
      try {
        isLoadingRef.current = true
        setLoading(true)
        setError(null)

        const response = await apiClient.getEditData(Number(appointmentId))

        if (!response.success || !response.data) {
          throw new Error(response.message || "Impossible de charger les données du rendez-vous")
        }

        let appt = response.data.appointment || response.data.data?.appointment || response.data
        const available_medicaments =
          response.data.available_medicaments ||
          response.data.data?.available_medicaments ||
          response.data.availableMedicaments ||
          []
        const available_analyses =
          response.data.available_analyses ||
          response.data.data?.available_analyses ||
          response.data.availableAnalyses ||
          []

        if (!appt || !appt.ID_RV) {
          if (response.data.ID_RV) {
            appt = response.data
          } else {
            throw new Error("Appointment data not found in response")
          }
        }

        setAppointment(appt)
        if (appt.medical_acts && Array.isArray(appt.medical_acts)) {
          // medical_acts may be an array of names (legacy) or {name, price} objects.
          const names: string[] = []
          const prices: Record<string, number> = {}
          appt.medical_acts.forEach((item: any) => {
            if (item && typeof item === "object") {
              if (item.name) {
                names.push(item.name)
                if (item.price != null) prices[item.name] = Number(item.price)
              }
            } else if (typeof item === "string") {
              names.push(item)
            }
          })
          setSelectedActs(names)
          setActPrices(prices)
        }
        setAvailableMedicaments(available_medicaments || [])
        setAvailableAnalyses(available_analyses || [])

        const caseDescValue = appt?.case_description?.case_description || ""
        setCaseDescription(caseDescValue)

        setDiagnostic(appt?.diagnostic || "")

        let parsedCustomValues = {};
        if (appt?.case_description?.custom_measures_values) {
          try {
            parsedCustomValues = typeof appt.case_description.custom_measures_values === 'string'
              ? JSON.parse(appt.case_description.custom_measures_values)
              : appt.case_description.custom_measures_values;
          } catch (e) {
            console.error("Failed to parse custom_measures_values:", e);
          }
        }

        setVitalSigns({
          weight: appt?.case_description?.weight?.toString() || "",
          pulse: appt?.case_description?.pulse?.toString() || "",
          temperature: appt?.case_description?.temperature?.toString() || "",
          blood_pressure: appt?.case_description?.blood_pressure || "",
          tall: appt?.case_description?.tall?.toString() || "",
          notes: appt?.case_description?.notes || "",
          custom_measures_values: parsedCustomValues,
        })
        setDdr(appt?.patient?.DDR || "")

        if (appt?.medicaments && Array.isArray(appt.medicaments) && appt.medicaments.length > 0) {
          // Group the flat medicament list back into ordonnances by ordonnance_no.
          const groups: Record<number, MedicationForm[]> = {}
          appt.medicaments.forEach((med: any) => {
            const no = Math.max(1, Number(med?.pivot?.ordonnance_no) || 1)
            ;(groups[no] ||= []).push({
              ID_Medicament: med?.ID_Medicament || "",
              name: med?.name || "",
              // The form is what lets the printout drop exactly ", Comprimé" from a
              // catalogue name and nothing else; it also drives the Auto dose unit.
              // It was never loaded, so after a reload both had to be guessed.
              type: med?.type || undefined,
              type_category: med?.type_category || undefined,
              pivot: {
                dosage: med?.pivot?.dosage || "",
                frequence: med?.pivot?.frequence || "",
                duree: med?.pivot?.duree ?? "",
                unite: med?.pivot?.unite || "",
              },
            })
          })
          const ordered = Object.keys(groups)
            .map(Number)
            .sort((a, b) => a - b)
            .map((no) => groups[no])
          setOrdonnancesAll(ordered.length > 0 ? ordered : [[]])
          setActiveOrd(0)
        }

        if (appt?.analyses && Array.isArray(appt.analyses) && appt.analyses.length > 0) {
          // Group the flat analyse list back into requests by analyse_no.
          const groups: Record<number, AnalysisForm[]> = {}
          appt.analyses.forEach((analysis: any) => {
            const no = Math.max(1, Number(analysis?.pivot?.analyse_no) || 1)
            ;(groups[no] ||= []).push({
              ID_Analyse: analysis?.ID_Analyse || "",
              name: analysis?.type_analyse || "",
            })
          })
          const ordered = Object.keys(groups)
            .map(Number)
            .sort((a, b) => a - b)
            .map((no) => groups[no])
          setAnalysesAll(ordered.length > 0 ? ordered : [[]])
          setActiveAnalyse(0)
        }

        try {
          const lastResponse = await apiClient.getLastAppointmentInfo(Number(appointmentId))

          if (lastResponse.success && lastResponse.data) {
            const rawData = lastResponse.data as any
            // Support both direct data and nested Laravel data property
            const actualData = rawData.data || rawData;

            const date = actualData.date || actualData.appointment_date || actualData.appointment?.appointment_date || ""
            const caseDesc = actualData.case_description || actualData.caseDescription || actualData.case?.case_description || ""

            let medicaments = []
            if (Array.isArray(actualData.medicaments)) {
              medicaments = actualData.medicaments.map((med: any) => ({
                id: med.id || med.ID_Medicament,
                name: med.name,
                // The pharmaceutical form. Without it the unit shown next to a
                // previous visit's dose was guessed from the name instead of
                // derived from the real form, so it could differ from what the
                // ordonnance printed.
                type: med.type || undefined,
                type_category: med.type_category || undefined,
                dosage: med.pivot?.dosage || med.dosage || "",
                frequence: med.pivot?.frequence || med.frequence || "",
                // ?? not ||: a stored "0" is falsy, and `|| ""` silently turned
                // the doctor's "no duration" into an empty field, so copying a
                // previous visit lost it.
                duree: med.pivot?.duree ?? med.duree ?? "",
                // The unit the doctor chose, so copy-from-previous-visit and the
                // history panel show the same unit the ordonnance printed.
                unite: med.pivot?.unite || med.unite || "",
              }))
            }

            let analyses = []
            if (Array.isArray(actualData.analyses)) {
              analyses = actualData.analyses.map((a: any) => ({
                id: a.id || a.ID_Analyse,
                name: a.name || a.type_analyse,
              }))
            }

            let parsedCustomValues = null;
            if (actualData.custom_measures_values) {
              try {
                parsedCustomValues = typeof actualData.custom_measures_values === 'string'
                  ? JSON.parse(actualData.custom_measures_values)
                  : actualData.custom_measures_values;
              } catch (e) {
                console.error("Failed to parse previous custom_measures_values:", e);
              }
            }

            setLastAppointment({
              date,
              case_description: caseDesc,
              medicaments,
              analyses,
              weight: actualData.weight,
              tall: actualData.tall,
              temperature: actualData.temperature,
              pulse: actualData.pulse,
              blood_pressure: actualData.blood_pressure,
              custom_measures_values: parsedCustomValues,
            })
          }
        } catch (err) {
          console.error("[v0] Error fetching last appointment:", err)
        }

        hasFetchedRef.current = true
      } catch (err) {
        console.error("[v0] Error fetching appointment data:", err)
        setError(err instanceof Error ? err.message : "Impossible de charger les données du rendez-vous")
      } finally {
        setLoading(false)
        isLoadingRef.current = false
      }
    }

    fetchData()
  }, [appointmentId])

  const addMedication = useCallback(() => {
    const newMedication: MedicationForm = {
      ID_Medicament: "",
      name: "",
      pivot: {
        dosage: "",
        frequence: "",
        duree: "3 mois",
      },
    }
    setMedications((prev) => [...prev, newMedication])
  }, [setMedications])

  /**
   * Dès qu'un produit est choisi, une ligne vide attend le suivant : le
   * médecin enchaîne les médicaments sans repasser par « Médicament ».
   * Aucune ligne n'est ajoutée s'il en reste déjà une vide, pour ne pas
   * empiler des lignes blanches dans l'ordonnance.
   */
  const ensureBlankMedicationRow = useCallback(() => {
    setMedications((prev) => {
      const hasBlank = prev.some((m) => !m.ID_Medicament && !(m.name || "").trim())
      if (hasBlank) return prev
      return [
        ...prev,
        {
          ID_Medicament: "",
          name: "",
          pivot: { dosage: "", frequence: "", duree: "3 mois" },
        },
      ]
    })
  }, [setMedications])

  // Add a new, empty ordonnance and switch to it.
  const addOrdonnance = useCallback(() => {
    setOrdonnancesAll((prev) => {
      const next = [...prev, []]
      setActiveOrd(next.length - 1)
      return next
    })
  }, [])

  // Remove an ordonnance (always keep at least one).
  const removeOrdonnance = useCallback((idx: number) => {
    setOrdonnancesAll((prev) => {
      if (prev.length <= 1) return [[]]
      const next = prev.filter((_, i) => i !== idx)
      setActiveOrd((cur) => Math.max(0, Math.min(cur > idx ? cur - 1 : cur, next.length - 1)))
      return next
    })
  }, [])

  const copyMedicamentFromLast = useCallback((medicament: LastAppointmentData["medicaments"][0]) => {
    const newMedication: MedicationForm = {
      ID_Medicament: medicament.id,
      name: medicament.name,
      type: medicament.type,
      type_category: medicament.type_category,
      pivot: {
        dosage: medicament.dosage || "",
        frequence: medicament.frequence || "",
        duree: medicament.duree ?? "",
        unite: medicament.unite || "",
      },
    }
    setMedications((prev) => [...prev, newMedication])
  }, [])

  const removeMedication = useCallback((index: number) => {
    setMedications((prev) => prev.filter((_, i) => i !== index))
  }, [])

  // Accept a free-text drug name the doctor typed (not in the catalog). It prints
  // on the ordonnance immediately and is persisted on save.
  const selectCustomMedication = useCallback((index: number, rawName: string) => {
    const name = rawName.trim()
    if (!name) return
    setMedications((prev) => {
      const updated = [...prev]
      updated[index] = {
        ...updated[index],
        ID_Medicament: "",
        name,
        custom: true,
        type: undefined,
        type_category: undefined,
      }
      return updated
    })
    setOpenMedicationDropdown(null)
    setMedicationSearchQuery("")
  }, [])

  // Rename a chosen medication. The edited name is what prints, so a changed
  // name turns the entry into a free-typed (custom) drug rather than staying
  // linked to the catalog. Leaving it unchanged keeps the catalog link.
  const commitMedName = useCallback((index: number, value: string) => {
    setEditingMedNameIndex(null)
    const name = value.trim()
    if (!name) return
    setMedications((prev) => {
      const updated = [...prev]
      const cur = updated[index]
      const catalogName = cur.ID_Medicament
        ? availableMedicaments.find((m) => m.ID_Medicament.toString() === cur.ID_Medicament.toString())?.name
        : undefined
      if (cur.ID_Medicament && name === catalogName) return prev
      updated[index] = { ...cur, name, ID_Medicament: "", custom: true }
      return updated
    })
  }, [availableMedicaments])

  /**
   * Remplace une ligne d'ordonnance par un équivalent choisi dans la boîte de
   * dialogue. Le nom vient de la base nationale : s'il existe dans le
   * catalogue du cabinet on relie la ligne au produit (donc à son prix et à sa
   * prise en charge), sinon on l'inscrit comme produit « hors liste ». La
   * posologie déjà saisie est conservée dans les deux cas.
   */
  const replaceWithEquivalent = useCallback(
    async (
      index: number,
      choice: {
        name: string
        refId: number | null
        ean13: string | null
        forme: string | null
        dosage: string | null
      },
    ) => {
      const target = (choice.name || "").trim()
      if (!target) return

      const apply = (found: Medicament, note?: string) => {
        setAvailableMedicaments((prev) => {
          const key = found.ID_Medicament.toString()
          const byId = new Map(prev.map((m) => [m.ID_Medicament.toString(), m]))
          byId.set(key, { ...(byId.get(key) || {}), ...found })
          return Array.from(byId.values())
        })
        setMedications((prev) => {
          const updated = [...prev]
          updated[index] = {
            ...updated[index],
            ID_Medicament: found.ID_Medicament.toString(),
            name: found.name,
            custom: false,
            type: found.type || undefined,
            type_category: found.type_category || undefined,
          }
          return updated
        })
        toast({ title: note || "Équivalent appliqué", description: found.name })
      }

      // Le produit choisi est rattaché (ou ajouté) au catalogue du cabinet, puis
      // la ligne d'ordonnance pointe dessus : plus de mention « hors liste ».
      // C'est le serveur qui identifie le produit, car les équivalents
      // officiels sont nommés sans leur forme galénique (« ANDOL 1000 MG »).
      try {
        const res = await apiClient.adoptReferenceMedicament({
          ref_id: choice.refId,
          ean13: choice.ean13,
          name: target,
          forme: choice.forme,
          dosage: choice.dosage,
        })
        if (res.resolved && res.medicament) {
          apply(
            res.medicament,
            res.status === "created"
              ? "Équivalent ajouté au catalogue"
              : res.status === "restored"
                ? "Équivalent réactivé au catalogue"
                : "Équivalent appliqué",
          )
          return
        }
      } catch {
        // base de référence absente ou injoignable : on tente le catalogue local
      }

      // Repli : un produit du catalogue qui porte exactement ce nom.
      const lower = target.toLowerCase()
      const local = availableMedicaments.find((m) => m.name.toLowerCase() === lower)
      if (local) {
        apply(local)
        return
      }
      try {
        const res = await apiClient.searchMedicaments(target)
        const rows = ((res.data as Medicament[]) || []).filter((m: any) => m && !m.archived)
        const exact =
          rows.find((m) => m.name.toLowerCase() === lower) ||
          rows.find((m) => m.name.toLowerCase().startsWith(lower))
        if (exact) {
          apply(exact)
          return
        }
      } catch {
        // on retombe sur la saisie libre ci-dessous
      }
      selectCustomMedication(index, target)
      toast({
        title: "Équivalent ajouté hors liste",
        description: `${target} n'a pas pu être identifié dans la base nationale — il sera imprimé tel quel.`,
      })
    },
    [availableMedicaments, selectCustomMedication, toast],
  )

  const updateMedication = useCallback(
    (index: number, field: string, value: string) => {
      setMedications((prevMedications) => {
        const current = prevMedications[index]
        if (!current) return prevMedications
        // Replace the edited line with a NEW object. This used to copy only the
        // array and then assign into `updated[index]` — the very object held
        // by the previous state — so every keystroke mutated React state in
        // place. With many lines and fast edits that is what made values
        // revert, land on the wrong line, or reach the autosave stale.
        let next: MedicationForm
        if (field === "ID_Medicament") {
          const med = availableMedicaments.find((m) => m.ID_Medicament.toString() === value)
          next = {
            ...current,
            ID_Medicament: value,
            ...(med
              ? { name: med.name, type: med.type || undefined, type_category: med.type_category || undefined }
              : {}),
          }
        } else if (field === "name") {
          next = { ...current, name: value }
        } else {
          next = { ...current, pivot: { ...current.pivot, [field]: value } }
        }
        const updated = [...prevMedications]
        updated[index] = next
        return updated
      })
    },
    [availableMedicaments],
  )

  const addAnalysis = useCallback(() => {
    const newAnalysis: AnalysisForm = {
      ID_Analyse: "",
      name: "",
    }
    setAnalyses((prev) => [...prev, newAnalysis])
  }, [setAnalyses])

  // Add a new, empty analysis request and switch to it.
  const addAnalyseRequest = useCallback(() => {
    setAnalysesAll((prev) => {
      const next = [...prev, []]
      setActiveAnalyse(next.length - 1)
      return next
    })
  }, [])

  // Remove an analysis request (always keep at least one).
  const removeAnalyseRequest = useCallback((idx: number) => {
    setAnalysesAll((prev) => {
      if (prev.length <= 1) return [[]]
      const next = prev.filter((_, i) => i !== idx)
      setActiveAnalyse((cur) => Math.max(0, Math.min(cur > idx ? cur - 1 : cur, next.length - 1)))
      return next
    })
  }, [])

  const copyAnalysisFromLast = useCallback((analysis: LastAppointmentData["analyses"][0]) => {
    const newAnalysis: AnalysisForm = {
      ID_Analyse: analysis.id,
      name: analysis.name,
    }
    setAnalyses((prev) => [...prev, newAnalysis])
  }, [])

  const copyCaseDescriptionFromLast = useCallback(() => {
    if (lastAppointment?.case_description) {
      setCaseDescription(lastAppointment.case_description)
      toast({
        title: "Copié",
        description: "La description du cas a été copiée du rendez-vous précédent.",
      })
    }
  }, [lastAppointment, toast])

  const removeAnalysis = useCallback((index: number) => {
    setAnalyses((prev) => prev.filter((_, i) => i !== index))
  }, [])

  const updateAnalysis = useCallback(
    (index: number, field: string, value: string) => {
      setAnalyses((prevAnalyses) => {
        const current = prevAnalyses[index]
        if (!current) return prevAnalyses
        const updated = [...prevAnalyses]
        if (field === "ID_Analyse") {
          // New object, not an assignment into the one the previous state
          // still holds (same in-place mutation as updateMedication had).
          const analysis = availableAnalyses.find((a) => a.ID_Analyse.toString() === value)
          updated[index] = { ...current, ID_Analyse: value, ...(analysis ? { name: analysis.type_analyse } : {}) }
        } else {
          updated[index] = { ...current, [field]: value }
        }
        return updated
      })
    },
    [availableAnalyses],
  )

  const toggleAnalysis = useCallback((availableAnalysis: Analysis) => {
    const idStr = availableAnalysis.ID_Analyse.toString()
    setAnalyses(prev => {
      const isSelected = prev.some(a => a.ID_Analyse.toString() === idStr)
      if (isSelected) {
        return prev.filter(a => a.ID_Analyse.toString() !== idStr)
      }
      return [...prev, { ID_Analyse: availableAnalysis.ID_Analyse, name: availableAnalysis.type_analyse }]
    })
  }, [])

  // Core save (no navigation, no success toast). Reused by the manual button and
  // the auto-save. Returns true on success.
  const saveDetails = useCallback(async (): Promise<boolean> => {
    try {
      setError(null)

      // Flatten every ordonnance into one list, tagging each med with its
      // ordonnance number (1-based) so the backend can regroup them.
      const medicamentsData = ordonnancesAll.flatMap((meds, ordIdx) =>
        meds
          .filter(isFilledMed)
          .map((med) => {
            const base = {
              dosage: med.pivot.dosage,
              frequence: med.pivot.frequence,
              duree: med.pivot.duree,
              unite: med.pivot.unite || "",
              ordonnance_no: ordIdx + 1,
            }
            return med.ID_Medicament && med.ID_Medicament !== ""
              ? { ID_Medicament: Number(med.ID_Medicament), ...base }
              : { custom_name: (med.name || "").trim(), ...base }
          }),
      )

      const analysesData = analysesAll.flatMap((list, anIdx) =>
        list
          .filter((analysis) => analysis.ID_Analyse && analysis.ID_Analyse !== "")
          .map((analysis) => ({
            ID_Analyse: Number(analysis.ID_Analyse),
            analyse_no: anIdx + 1,
          })),
      )

      const requestData = {
        case_description: caseDescription || "",
        weight: vitalSigns.weight ? Number(vitalSigns.weight) : undefined,
        pulse: vitalSigns.pulse ? Number(vitalSigns.pulse) : undefined,
        temperature: vitalSigns.temperature ? Number(vitalSigns.temperature) : undefined,
        blood_pressure: vitalSigns.blood_pressure || undefined,
        tall: vitalSigns.tall ? Number(vitalSigns.tall) : undefined,
        spo2: null,
        DDR: ddr || undefined,
        notes: vitalSigns.notes || undefined,
        custom_measures_values: vitalSigns.custom_measures_values,
        diagnostic: diagnostic || "",
        medicaments: medicamentsData,
        analyses: analysesData,
      }

      const response = await apiClient.updateAppointmentDetails(Number(appointmentId), requestData)
      if (!response.success) {
        throw new Error(response.message || "Impossible d'enregistrer les détails du rendez-vous")
      }

      const cacheKey = `${process.env.NEXT_PUBLIC_API_URL || "/api"}/appointments/${appointmentId}/edit-data`
      if (typeof window !== "undefined") {
        sessionStorage.removeItem(`api-cache-${cacheKey}`)
      }
      return true
    } catch (err) {
      console.error("Error saving appointment:", err)
      setError(err instanceof Error ? err.message : "Impossible d'enregistrer les détails du rendez-vous")
      return false
    }
  }, [appointmentId, ordonnancesAll, analysesAll, caseDescription, vitalSigns, ddr, diagnostic])

  // Keep a ref so the debounced auto-save always calls the latest version
  // without re-arming the timer on every keystroke.
  const saveDetailsRef = useRef(saveDetails)
  useEffect(() => { saveDetailsRef.current = saveDetails }, [saveDetails])

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      setSaving(true)
      // Through the queue: pressing "Enregistrer" while an autosave is still on
      // the wire used to start a second, concurrent save.
      const ok = await runSaveQueueRef.current()
      setSaving(false)
      if (ok) {
        toast({ title: "Succès", description: "Détails du rendez-vous sauvegardés avec succès!" })
        setTimeout(() => router.push("/medecin"), 500)
      } else {
        toast({ title: "Erreur", description: "Erreur lors de la sauvegarde", variant: "destructive" })
      }
    },
    [toast, router],
  )

  // ── Save queue ───────────────────────────────────────────────────────────
  // Every save — the debounced autosave, the flush when the page is hidden or
  // left, and the "Enregistrer" button — goes through runSaveQueue, which lets
  // only ONE request be on the wire at a time.
  //
  // Each save replaces all of the appointment's prescription lines. Before, the
  // three triggers each called saveDetails on their own, so during heavy editing
  // several saves overlapped, and whichever finished last won. When an older
  // snapshot finished after a newer one, the newest edits were erased. Now a
  // save requested while one is running just asks for one more pass, and that
  // pass reads the latest state — so the last thing saved is always the latest.
  //
  // A failed save used to be dropped for good unless the doctor typed again.
  // It is now retried with backoff, and the unsaved state stays flagged so
  // leaving the page still flushes it.
  const dirtyRef = useRef(false)
  const saveInFlightRef = useRef<Promise<boolean> | null>(null)
  const saveAgainRef = useRef(false)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryAttemptsRef = useRef(0)
  const MAX_SAVE_RETRIES = 4

  const runSaveQueue = useCallback((): Promise<boolean> => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
    if (saveInFlightRef.current) {
      saveAgainRef.current = true
      return saveInFlightRef.current
    }
    const run = (async () => {
      let ok = true
      setAutoSaving(true)
      try {
        do {
          saveAgainRef.current = false
          // Cleared before the request, so an edit made while it is in flight
          // flags the state dirty again and is picked up by the next pass.
          dirtyRef.current = false
          ok = await saveDetailsRef.current()
          if (!ok) {
            dirtyRef.current = true
            break
          }
        } while (saveAgainRef.current)
      } finally {
        saveInFlightRef.current = null
        setAutoSaving(false)
      }

      if (ok) {
        retryAttemptsRef.current = 0
        setLastSavedAt(Date.now())
      } else if (retryAttemptsRef.current < MAX_SAVE_RETRIES) {
        const delay = [2000, 5000, 10000, 20000][retryAttemptsRef.current] ?? 20000
        retryAttemptsRef.current += 1
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null
          void runSaveQueueRef.current()
        }, delay)
      }
      return ok
    })()
    saveInFlightRef.current = run
    return run
  }, [])
  const runSaveQueueRef = useRef(runSaveQueue)
  useEffect(() => { runSaveQueueRef.current = runSaveQueue }, [runSaveQueue])

  // Auto-save: debounce edits so the doctor never has to click "Enregistrer".
  const firstAutoSaveSkipped = useRef(false)
  useEffect(() => {
    if (loading) return
    // Skip the first run right after the appointment data is loaded into state.
    if (!firstAutoSaveSkipped.current) {
      firstAutoSaveSkipped.current = true
      return
    }
    dirtyRef.current = true
    // A fresh edit earns a fresh set of retries.
    retryAttemptsRef.current = 0
    const t = setTimeout(() => {
      void runSaveQueueRef.current()
    }, 1500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseDescription, diagnostic, ddr, vitalSigns, ordonnancesAll, analysesAll, loading])

  // Flush an edit still sitting in the debounce window when this page goes
  // away: on unmount (in-app navigation) and on pagehide/hidden (tab close,
  // reload, switching apps on a tablet). Through the queue, so it never races
  // a save already in flight.
  useEffect(() => {
    const flush = () => {
      if (!dirtyRef.current) return
      void runSaveQueueRef.current()
    }
    const onPageHide = () => flush()
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush()
    }
    window.addEventListener("pagehide", onPageHide)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("pagehide", onPageHide)
      document.removeEventListener("visibilitychange", onVisibility)
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
      flush()
    }
  }, [])

  const formatDate = (dateString: string) => {
    return formatGlobalDate(dateString)
  }

  const formatTime = (dateString: string) => {
    return new Date(dateString).toLocaleTimeString("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
    })
  }

  const getBorderColor = (value: string | null) => {
    switch (value) {
      case "-+":
        return "border-green-500 bg-green-50"
      case "+":
        return "border-yellow-500 bg-yellow-50"
      case "++":
        return "border-orange-500 bg-orange-50"
      case "+++":
        return "border-red-500 bg-red-50"
      default:
        return "border-gray-300"
    }
  }

  const calculateBMI = (weight: number, height: number) => {
    if (!weight || !height || height === 0) return null
    const heightInMeters = height / 100
    return weight / (heightInMeters * heightInMeters)
  }

  const getBMIColor = useCallback((bmi: number | null) => {
    if (!bmi) return "text-gray-500"
    if (bmi < 18.5) return "text-blue-600"
    if (bmi < 25) return "text-green-600"
    if (bmi < 30) return "text-orange-600"
    return "text-red-600"
  }, [])

  const getBMIStatus = (bmi: number | null) => {
    if (!bmi) return "N/A"
    if (bmi < 18.5) return "Insuffisance pondérale"
    if (bmi < 25) return "Normal"
    if (bmi < 30) return "Surpoids"
    return "Obésité"
  }

  const getTemperatureColor = useCallback((temp: number | null) => {
    if (!temp) return "border-gray-300"
    if (temp >= 36.5 && temp <= 37.5) return "border-green-500 bg-green-50"
    if ((temp >= 36 && temp < 36.5) || (temp > 37.5 && temp <= 38)) return "border-yellow-500 bg-yellow-50"
    if ((temp >= 35.5 && temp < 36) || (temp > 38 && temp <= 38.5)) return "border-orange-500 bg-orange-50"
    return "border-red-500 bg-red-50"
  }, [])

  const getPulseColor = useCallback((pulse: number | null) => {
    if (!pulse) return "border-gray-300"
    if (pulse >= 60 && pulse <= 100) return "border-green-500 bg-green-50"
    if ((pulse >= 50 && pulse < 60) || (pulse > 100 && pulse <= 110)) return "border-yellow-500 bg-yellow-50"
    if ((pulse >= 40 && pulse < 50) || (pulse > 110 && pulse <= 120)) return "border-orange-500 bg-orange-50"
    return "border-red-500 bg-red-50"
  }, [])

  const getTensionColor = useCallback((bloodPressure: string | null) => {
    if (!bloodPressure) return "border-gray-300"

    const [systolic, diastolic] = bloodPressure.split("/").map(Number)
    if (!systolic || !diastolic) return "border-gray-300"

    if (systolic < 120 && diastolic < 80) return "border-green-500 bg-green-50"
    if (systolic >= 120 && systolic <= 129 && diastolic < 80) return "border-yellow-500 bg-yellow-50"
    if ((systolic >= 130 && systolic <= 139) || (diastolic >= 80 && diastolic <= 89))
      return "border-orange-500 bg-orange-50"
    return "border-red-500 bg-red-50"
  }, [])

  const getGlycimideColor = useCallback((value: number | null) => {
    if (!value) return "border-gray-300"
    if (value < 70) return "border-blue-500 bg-blue-50"
    if (value >= 70 && value <= 99) return "border-green-500 bg-green-50"
    if (value >= 100 && value <= 125) return "border-orange-500 bg-orange-50"
    return "border-red-500 bg-red-50"
  }, [])

  const getGlycimideStatus = (value: number | null) => {
    if (!value) return "N/A"
    if (value < 70) return "Basse (hypoglycémie)"
    if (value >= 70 && value <= 99) return "Normale"
    if (value >= 100 && value <= 125) return "Élevée (pré-diabète)"
    return "Très élevée (diabète)"
  }

  const bmi = useMemo(
    () =>
      calculateBMI(vitalSigns.weight ? Number(vitalSigns.weight) : 0, vitalSigns.tall ? Number(vitalSigns.tall) : 0),
    [vitalSigns.weight, vitalSigns.tall],
  )


  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin mx-auto mb-4 text-blue-600" />
          <p className="text-gray-600">Chargement des détails du rendez-vous...</p>
        </div>
      </div>
    )
  }

  if (error || !appointment) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <p className="text-red-600 mb-4">{error || "Rendez-vous introuvable"}</p>
          <Button onClick={() => router.push("/medecin")}>Retour au tableau de bord</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="pg-stagger p-4 max-w-[1800px] mx-auto">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-blue-700 flex items-center">
            <User className="w-5 h-5 mr-2" />
            {formatName(appointment.patient.first_name, appointment.patient.last_name)}
          </h1>
          <p className="mt-1 text-sm text-gray-500">Détails du Rendez-vous</p>
        </div>

        {/* Medical Acts + Payment Section */}
        <div className="mt-4 md:mt-0 md:ml-auto mr-6 flex items-center gap-2">
          <label className="flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 cursor-pointer select-none">
            <Checkbox
              checked={!!appointment.is_free_consultation}
              onCheckedChange={handleToggleFreeConsultation}
              disabled={savingFreeConsultation}
            />
            Consultation gratuite
          </label>

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="border-pink-200 text-pink-700 hover:bg-pink-50 hover:text-pink-800 gap-2">
                <Stethoscope className="h-4 w-4" />
                Actes Médicaux
                <Badge className="ml-2 bg-pink-100 text-pink-700 hover:bg-pink-200 border-0">
                  {totalActsPrice} DH
                </Badge>
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[420px] max-w-[95vw] p-0" align="end">
              <div className="p-4 bg-pink-50 border-b border-pink-100">
                <h4 className="font-medium text-pink-900 flex items-center gap-2">
                  <Stethoscope className="h-4 w-4" />
                  Actes Médicaux
                </h4>
                <p className="text-xs text-pink-600 mt-1">Sélectionnez les actes effectués</p>
              </div>
              <div className="p-2 max-h-[300px] overflow-y-auto">
                {medicalActs.map((act) => {
                  const selected = selectedActs.includes(act.name)
                  return (
                  <div
                    key={act.name}
                    onClick={() => handleActToggle(act.name)}
                    className={`
                        cursor-pointer rounded-md p-2 flex items-center justify-between transition-colors
                        ${selected
                        ? "bg-pink-50 text-pink-900"
                        : "hover:bg-gray-50 text-gray-700"}
                        ${appointment?.type === "Contrôle" && act.name === "Consultation" ? "opacity-50 cursor-not-allowed" : ""}
                      `}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className={`
                          w-4 h-4 rounded border flex items-center justify-center transition-colors flex-shrink-0
                          ${selected ? "bg-pink-500 border-pink-500" : "border-gray-300 bg-white"}
                        `}>
                        {selected && <Check className="h-3 w-3 text-white" />}
                      </div>
                      <span className="text-sm truncate">{act.name}</span>
                    </div>
                    {selected ? (
                      // Edit the price for this appointment; the paid total is their sum.
                      <div className="flex items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                        <Input
                          type="number"
                          min="0"
                          inputMode="numeric"
                          value={appointment?.is_free_consultation ? 0 : (actPrices[act.name] ?? act.price)}
                          onChange={(e) => handleActPriceChange(act.name, e.target.value)}
                          onBlur={handleActPriceBlur}
                          disabled={!!appointment?.is_free_consultation}
                          title={appointment?.is_free_consultation ? "Consultation gratuite — prix non modifiable" : undefined}
                          className="h-7 w-24 text-right text-sm border-pink-200 bg-white text-pink-800 font-semibold disabled:opacity-60 disabled:cursor-not-allowed"
                        />
                        <span className="text-xs text-pink-600">DH</span>
                      </div>
                    ) : (
                      <span className="text-xs font-semibold bg-gray-100 px-1.5 py-0.5 rounded text-gray-500">
                        {act.price} DH
                      </span>
                    )}
                  </div>
                  )
                })}
              </div>
              <div className="p-3 border-t bg-gray-50 flex items-center justify-between">
                <span className="text-sm font-medium text-gray-600">Total des actes</span>
                <span className="text-sm font-bold text-pink-700">{totalActsPrice} DH</span>
              </div>
            </PopoverContent>
          </Popover>

          {/* Authoritative paid amount, as actually persisted server-side —
              usually equal to the sum of selected act prices, but not always
              (e.g. set directly via the completion modal), so this reads
              appointment.payement rather than recomputing from acts. */}
          <div className="flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1">
            <span className="text-xs font-medium text-emerald-700 whitespace-nowrap">Payé</span>
            <span className="text-emerald-800 font-semibold">{appointment?.payement ?? totalActsPrice} DH</span>
            {savingPayment && <Loader2 className="h-3 w-3 animate-spin text-emerald-600" />}
          </div>

          <Button
            variant="outline"
            className="border-indigo-200 text-indigo-700 hover:bg-indigo-50 hover:text-indigo-800 gap-2 ml-2"
            onClick={() => setShowFacturePreview(true)}
            disabled={selectedActs.length === 0 && !appointment?.payement}
            title={selectedActs.length === 0 && !appointment?.payement ? "Sélectionnez des actes ou appliquez un prix d'abord" : "Imprimer la facture"}
          >
            <Receipt className="h-4 w-4" />
            Facture
          </Button>
        </div>

        <div className="flex items-center space-x-4 mt-4 md:mt-0">
          <Badge variant="secondary" className="bg-blue-100 text-blue-800">
            <Calendar className="w-3 h-3 mr-1" />
            {formatDate(appointment.appointment_date)}
          </Badge>
          <Badge variant="secondary" className="bg-purple-100 text-purple-800">
            <Clock className="w-3 h-3 mr-1" />
            {formatTime(appointment.updated_at || appointment.appointment_date)}
          </Badge>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        <ResizablePanelGroup direction="horizontal" className="hidden xl:flex items-stretch min-h-[800px] mb-6">
          {/* LEFT PANEL */}
          <ResizablePanel defaultSize={25} minSize={20}>
            <div className="h-full overflow-y-auto space-y-6 pr-2">
              <Card>
                <CardHeader className="bg-gradient-to-r from-blue-50 to-blue-50 py-4">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-lg text-blue-700 flex items-center">
                      <FileText className="w-5 h-5 mr-3" />
                      Description du Cas
                    </CardTitle>
                    <Badge variant="outline" className="text-blue-600 border-blue-200">
                      OBLIGATOIRE
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="p-4 space-y-4">
                  {caseConfig.case_description_cumulative && priorCaseHistory.length > 0 && (
                    <div>
                      <label className="block text-xs font-medium text-blue-700 mb-1">
                        Historique des descriptions ({priorCaseHistory.length})
                      </label>
                      <div className="max-h-[220px] overflow-y-auto rounded-md border border-blue-200 bg-white/70 divide-y divide-blue-100">
                        {priorCaseHistory.map((entry) => (
                          <div key={entry.ID_RV} className="p-3">
                            <p className="text-[11px] font-semibold text-blue-500 mb-1">{entry.date}</p>
                            <p className="whitespace-pre-wrap text-sm text-blue-800">{entry.case_description}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {caseConfig.case_description_cumulative && (
                    <label className="block text-xs font-medium text-blue-700">Description du jour</label>
                  )}
                  <AutocompleteTextarea
                    value={caseDescription}
                    onChange={setCaseDescription}
                    enabled={caseConfig.case_autosuggest}
                    suggestions={caseSuggestions}
                    placeholder="Décrivez les plaintes et symptômes du patient..."
                    className="min-h-[120px] resize-y text-blue-700 bg-blue-50/50 border-blue-200 focus-visible:ring-blue-500 placeholder:text-blue-300"
                    rows={4}
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {caseConfig.show_height && (
                      <div>
                        <label className="block text-xs font-medium text-blue-700 mb-1">Taille (cm)</label>
                        <Input
                          type="number"
                          min="0"
                          step="0.1"
                          value={vitalSigns.tall}
                          onChange={(e) => setVitalSigns({ ...vitalSigns, tall: e.target.value })}
                          className="h-8 text-blue-700 bg-blue-50/50 border-blue-200 focus-visible:ring-blue-500"
                        />
                      </div>
                    )}
                    {caseConfig.show_weight && (
                      <div>
                        <label className="block text-xs font-medium text-blue-700 mb-1">Poids (kg)</label>
                        <Input
                          type="number"
                          min="0"
                          step="0.1"
                          value={vitalSigns.weight}
                          onChange={(e) => setVitalSigns({ ...vitalSigns, weight: e.target.value })}
                          className="h-8 text-blue-700 bg-blue-50/50 border-blue-200 focus-visible:ring-blue-500"
                        />
                      </div>
                    )}
                    {caseConfig.show_temperature && (
                      <div>
                        <label className="block text-xs font-medium text-blue-700 mb-1">Température (°C)</label>
                        <Input
                          type="number"
                          min="0"
                          step="0.1"
                          value={vitalSigns.temperature}
                          onChange={(e) => setVitalSigns({ ...vitalSigns, temperature: e.target.value })}
                          className="h-8 text-blue-700 bg-blue-50/50 border-blue-200 focus-visible:ring-blue-500"
                        />
                      </div>
                    )}
                    {caseConfig.show_pulse && (
                      <div>
                        <label className="block text-xs font-medium text-blue-700 mb-1">Pouls (bpm)</label>
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          value={vitalSigns.pulse}
                          onChange={(e) => setVitalSigns({ ...vitalSigns, pulse: e.target.value })}
                          className="h-8 text-blue-700 bg-blue-50/50 border-blue-200 focus-visible:ring-blue-500"
                        />
                      </div>
                    )}
                    {caseConfig.show_pressure && (
                      <div>
                        <label className="block text-xs font-medium text-blue-700 mb-1">Tension Artérielle</label>
                        <Input
                          type="text"
                          value={vitalSigns.blood_pressure}
                          onChange={(e) => setVitalSigns({ ...vitalSigns, blood_pressure: e.target.value })}
                          placeholder="ex: 120/80"
                          className="h-8 text-blue-700 bg-blue-50/50 border-blue-200 focus-visible:ring-blue-500"
                        />
                      </div>
                    )}

                    {caseConfig.custom_measures && caseConfig.custom_measures.map((measure, idx) => {
                      const measureKey = measure.name;
                      const val = vitalSigns.custom_measures_values[measureKey] || vitalSigns.custom_measures_values[measure.short] || "";
                      const numVal = parseFloat(val);
                      let colorClass = "border-gray-200 focus-visible:ring-blue-500 placeholder:text-blue-300";

                      if (val && !isNaN(numVal)) {
                        if (measure.min_value && numVal < parseFloat(measure.min_value)) {
                          colorClass = `border-${measure.color}-500 bg-${measure.color}-50 text-${measure.color}-700`;
                        } else if (measure.max_value && numVal > parseFloat(measure.max_value)) {
                          colorClass = `border-${measure.color}-500 bg-${measure.color}-50 text-${measure.color}-700`;
                        } else {
                          colorClass = "border-green-500 bg-green-50 text-green-700";
                        }
                      }

                      return (
                        <div key={idx}>
                          <label className="block text-xs font-medium text-blue-700 mb-1">
                            {measure.name} {measure.short ? `(${measure.short})` : ''}
                          </label>
                          {measure.choices ? (
                            <select
                              value={val}
                              onChange={(e) => setVitalSigns({
                                ...vitalSigns,
                                custom_measures_values: {
                                  ...vitalSigns.custom_measures_values,
                                  [measureKey]: e.target.value
                                }
                              })}
                              className={`h-8 w-full border-2 rounded-md px-2 text-sm ${colorClass} bg-blue-50/50`}
                            >
                              <option value="">Sélectionner...</option>
                              {measure.choices.split(',').map((choice: string, ci: number) => (
                                <option key={ci} value={choice.trim()}>{choice.trim()}</option>
                              ))}
                            </select>
                          ) : (
                            <Input
                              type="text"
                              value={val}
                              onChange={(e) => setVitalSigns({
                                ...vitalSigns,
                                custom_measures_values: {
                                  ...vitalSigns.custom_measures_values,
                                  [measureKey]: e.target.value
                                }
                              })}
                              placeholder={`Min: ${measure.min_value} | Max: ${measure.max_value}`}
                              className={`h-8 border-2 ${colorClass} bg-blue-50/50`}
                            />
                          )}
                        </div>
                      );
                    })}
                    {/* DDR Field */}
                    {caseConfig.show_ddr && (
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-blue-700 mb-1">DDR (Date des Dernières Règles)</label>
                      <Input
                        type="date"
                        value={ddr}
                        onChange={(e) => setDdr(e.target.value)}
                        className="h-8 text-blue-700 bg-blue-50/50 border-blue-200 focus-visible:ring-blue-500"
                      />
                      {ddr && (() => {
                        const ddrDate = new Date(ddr)
                        const today = new Date()
                        today.setHours(0, 0, 0, 0) // Reset time to compare dates only
                        ddrDate.setHours(0, 0, 0, 0)

                        // Check if DDR is in the future
                        if (ddrDate > today) {
                          return (
                            <div className="mt-2 p-3 rounded-lg border-2 bg-red-50 border-red-300">
                              <div className="flex items-center gap-2">
                                <span className="text-red-700 text-xs font-bold">⚠️ Erreur:</span>
                                <span className="text-red-600 text-xs">La DDR ne peut pas être dans le futur</span>
                              </div>
                            </div>
                          )
                        }

                        const diffMs = today.getTime() - ddrDate.getTime()
                        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
                        const weeks = Math.floor(Math.abs(diffDays) / 7)
                        const days = Math.abs(diffDays) % 7

                        // Calculate DPA (Naegele's Rule: DDR + 1 year - 3 months + 7 days)
                        const dpa = new Date(ddrDate)
                        dpa.setFullYear(dpa.getFullYear() + 1)
                        dpa.setMonth(dpa.getMonth() - 3)
                        dpa.setDate(dpa.getDate() + 7)

                        // Determine trimester and color
                        let trimester = ""
                        let bgColor = ""
                        let textColor = ""
                        let borderColor = ""

                        if (weeks <= 12) {
                          trimester = "1er Trimestre"
                          bgColor = "bg-green-50"
                          textColor = "text-green-700"
                          borderColor = "border-green-300"
                        } else if (weeks <= 27) {
                          trimester = "2ème Trimestre"
                          bgColor = "bg-yellow-50"
                          textColor = "text-yellow-700"
                          borderColor = "border-yellow-300"
                        } else if (weeks <= 40) {
                          trimester = "3ème Trimestre"
                          bgColor = "bg-orange-50"
                          textColor = "text-orange-700"
                          borderColor = "border-orange-300"
                        } else {
                          trimester = "Post-terme"
                          bgColor = "bg-red-50"
                          textColor = "text-red-700"
                          borderColor = "border-red-300"
                        }

                        return (
                          <div className={`mt-2 p-3 rounded-lg border-2 ${bgColor} ${borderColor}`}>
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span className={`text-xs font-bold ${textColor}`}>
                                  🤰 {weeks} SA + {days}j
                                </span>
                                <span className={`text-xs font-semibold px-2 py-1 rounded ${bgColor} ${textColor} border ${borderColor}`}>
                                  {trimester}
                                </span>
                              </div>

                              <div className={`text-xs ${textColor} font-medium`}>
                                📅 DPA: {dpa.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}
                              </div>

                              {weeks <= 40 && (
                                <div className="w-full bg-gray-200 rounded-full h-2 mt-2">
                                  <div
                                    className={`h-2 rounded-full transition-all ${weeks <= 12 ? 'bg-green-500' :
                                      weeks <= 27 ? 'bg-yellow-500' :
                                        'bg-orange-500'
                                      }`}
                                    style={{ width: `${Math.min((weeks / 40) * 100, 100)}%` }}
                                  />
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })()}
                    </div>
                    )}

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-blue-700 mb-1">Notes</label>
                      <Input
                        value={vitalSigns.notes}
                        onChange={(e) => setVitalSigns({ ...vitalSigns, notes: e.target.value })}
                        placeholder="Observations supplémentaires"
                        className="h-8 text-blue-700 bg-blue-50/50 border-blue-200 focus-visible:ring-blue-500 placeholder:text-blue-300"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-blue-700 mb-1">Diagnostic</label>
                    <Textarea
                      value={diagnostic}
                      onChange={(e) => setDiagnostic(e.target.value)}
                      placeholder="Diagnostic du patient..."
                      className="min-h-[100px] resize-y text-blue-700 bg-blue-50/50 border-blue-200 focus-visible:ring-blue-500 placeholder:text-blue-300"
                      rows={3}
                    />
                  </div>
                </CardContent>
              </Card>
            </div>
          </ResizablePanel>

          <ResizableHandle withHandle className="w-1.5 bg-blue-100 hover:bg-blue-300 cursor-col-resize transition-colors" />

          {/* MIDDLE PANEL */}
          <ResizablePanel defaultSize={50} minSize={30}>
            <div className="h-full overflow-y-auto space-y-6 px-2">
              <Card>
                <CardHeader className="bg-gradient-to-r from-blue-50 to-blue-50 py-4">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-lg text-blue-700 flex items-center">
                      <Pills className="w-5 h-5 mr-3" />
                      Plan de Traitement
                    </CardTitle>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs bg-green-500 text-white hover:bg-green-600"
                        onClick={() => setShowPrintPreview(true)}
                      >
                        <Print className="w-3 h-3 mr-1" />
                        Imprimer
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-4">
                  {/* Ordonnance tabs — one RDV can have several ordonnances */}
                  <div className="flex items-center gap-1.5 flex-wrap mb-3 pb-3 border-b">
                    {ordonnancesAll.map((ord, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setActiveOrd(i)}
                        className={cn(
                          "group flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold border transition-colors",
                          activeOrd === i
                            ? "border-blue-500 bg-blue-600 text-white"
                            : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50",
                        )}
                      >
                        <span>Ordonnance {i + 1}</span>
                        {ord.length > 0 && (
                          <span className={cn(
                            "rounded-full px-1.5 text-[10px]",
                            activeOrd === i ? "bg-white/25 text-white" : "bg-gray-100 text-gray-500",
                          )}>{ord.length}</span>
                        )}
                        {ordonnancesAll.length > 1 && (
                          <span
                            role="button"
                            tabIndex={-1}
                            onClick={(e) => { e.stopPropagation(); removeOrdonnance(i) }}
                            title="Supprimer cette ordonnance"
                            className={cn(
                              "ml-0.5 rounded p-0.5 hover:bg-red-100 hover:text-red-600",
                              activeOrd === i ? "text-white/80" : "text-gray-400",
                            )}
                          >
                            <Trash2 className="h-3 w-3" />
                          </span>
                        )}
                      </button>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs border-dashed"
                      onClick={addOrdonnance}
                    >
                      <Plus className="w-3 h-3 mr-1" />
                      Ordonnance
                    </Button>
                  </div>
                  <div className="space-y-4">
                    <div className="space-y-3">
                      {medications.map((med, medIndex) => (
                        <div key={medIndex} className="p-3 bg-gray-50 rounded-lg border text-sm">
                          <div className="mb-2 flex items-center gap-1.5">
                            {editingMedNameIndex === medIndex ? (
                              <>
                                <Input
                                  autoFocus
                                  defaultValue={
                                    med.ID_Medicament
                                      ? availableMedicaments.find(
                                          (m) => m.ID_Medicament.toString() === med.ID_Medicament.toString(),
                                        )?.name || med.name || ""
                                      : med.name || ""
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault()
                                      commitMedName(medIndex, (e.target as HTMLInputElement).value)
                                    } else if (e.key === "Escape") {
                                      setEditingMedNameIndex(null)
                                    }
                                  }}
                                  onBlur={(e) => commitMedName(medIndex, e.target.value)}
                                  placeholder="Nom du médicament"
                                  className="h-9 flex-1 bg-white"
                                />
                                <span className="flex-shrink-0 text-[10px] font-medium text-blue-600">Entrée pour valider</span>
                              </>
                            ) : (
                            <div className="flex-1 min-w-0">
                            <Popover
                              open={openMedicationDropdown === medIndex}
                              onOpenChange={(open) => {
                                setOpenMedicationDropdown(open ? medIndex : null)
                                if (!open) setMedicationSearchQuery("")
                              }}
                            >
                              <PopoverTrigger asChild>
                                <button
                                  type="button"
                                  className="w-full flex justify-between items-center px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 text-left bg-white hover:bg-gray-50 h-9"
                                >
                                  <span className="text-gray-700 truncate flex items-center gap-1.5 min-w-0">
                                    {med.ID_Medicament ? (
                                      <span className="truncate">
                                        {availableMedicaments.find(
                                          (m) => m.ID_Medicament.toString() === med.ID_Medicament.toString(),
                                        )?.name || med.name}
                                      </span>
                                    ) : med.name ? (
                                      <>
                                        <span className="truncate">{med.name}</span>
                                        <span className="flex-shrink-0 text-[10px] font-medium bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">
                                          hors liste
                                        </span>
                                      </>
                                    ) : (
                                      <span className="text-gray-400">Sélectionner...</span>
                                    )}
                                  </span>
                                  <ChevronsUpDown className="h-4 w-4 opacity-50 flex-shrink-0" />
                                </button>
                              </PopoverTrigger>
                              <PopoverContent className="w-[300px] p-0" align="start">
                                <Command shouldFilter={false}>
                                  <CommandInput
                                    placeholder="Nom, DCI ou matière première…"
                                    value={medicationSearchQuery}
                                    onValueChange={setMedicationSearchQuery}
                                  />
                                  <CommandList>
                                    <CommandEmpty>
                                      <span className="text-gray-400">
                                        {dciSearching
                                          ? "Recherche par molécule…"
                                          : "Tapez un nom, une DCI (ex. « paracétamol ») ou un dosage…"}
                                      </span>
                                    </CommandEmpty>
                                    {medicationSearchQuery.trim() && (
                                      <CommandGroup heading="Hors liste (non répertorié)">
                                        <CommandItem
                                          value={`__custom__${medicationSearchQuery}`}
                                          onSelect={() => {
                                            selectCustomMedication(medIndex, medicationSearchQuery)
                                            ensureBlankMedicationRow()
                                          }}
                                          className="m-1 cursor-pointer rounded-md border border-amber-200 bg-amber-50 text-amber-900 data-[selected=true]:bg-amber-100"
                                        >
                                          <div className="mr-2 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-amber-100">
                                            <Plus className="h-4 w-4 text-amber-700" />
                                          </div>
                                          <div className="flex flex-col min-w-0">
                                            <span className="font-medium truncate">
                                              Ajouter «&nbsp;{medicationSearchQuery.trim()}&nbsp;»
                                            </span>
                                            <span className="text-[11px] text-amber-600">
                                              Médicament personnalisé, imprimé sur l'ordonnance
                                            </span>
                                          </div>
                                        </CommandItem>
                                      </CommandGroup>
                                    )}
                                    <CommandGroup className="max-h-[300px] overflow-y-auto">
                                      {filteredMedicaments.slice(0, 100).map((medicament) => (
                                        <CommandItem
                                          key={medicament.ID_Medicament}
                                          onSelect={() => {
                                            updateMedication(medIndex, "ID_Medicament", medicament.ID_Medicament.toString())
                                            setOpenMedicationDropdown(null)
                                            setMedicationSearchQuery("")
                                            // la ligne suivante est prête pour le médicament d'après
                                            ensureBlankMedicationRow()
                                          }}
                                        >
                                          <Check
                                            className={cn(
                                              "mr-2 h-4 w-4",
                                              medicament.ID_Medicament.toString() === med.ID_Medicament.toString()
                                                ? "opacity-100"
                                                : "opacity-0",
                                            )}
                                          />
                                          <span className="flex-1 min-w-0">
                                            <span className="block truncate">{medicament.name}</span>
                                            {/* DCI / matière première : affichée quand c'est elle
                                                qui a fait remonter le produit. */}
                                            {medicament.composition &&
                                              dciMatchIds.has(medicament.ID_Medicament.toString()) && (
                                                <span className="mt-0.5 block truncate text-[11px] text-indigo-600">
                                                  DCI&nbsp;: {medicament.composition}
                                                </span>
                                              )}
                                          </span>
                                          {dciMatchIds.has(medicament.ID_Medicament.toString()) && (
                                            <span className="ml-1 flex-shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                              DCI
                                            </span>
                                          )}
                                          {medicament.is_favorite && (
                                            <Star className="ml-1 h-3 w-3 fill-yellow-400 text-yellow-400 flex-shrink-0" />
                                          )}
                                        </CommandItem>
                                      ))}
                                      {dciSearching && (
                                        <div className="flex items-center gap-2 px-3 py-2 text-[11px] text-gray-400">
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                          Recherche par DCI / matière première…
                                        </div>
                                      )}
                                    </CommandGroup>
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                            </div>
                            )}
                            {editingMedNameIndex !== medIndex && med.ID_Medicament && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  setEquivalentsTarget({
                                    index: medIndex,
                                    id: Number(med.ID_Medicament),
                                    name:
                                      availableMedicaments.find(
                                        (m) => m.ID_Medicament.toString() === med.ID_Medicament.toString(),
                                      )?.name || med.name || "",
                                  })
                                }
                                title="Équivalents et prix — voir les produits moins chers"
                                className="h-9 w-9 flex-shrink-0 text-indigo-600 hover:bg-indigo-50"
                              >
                                <ArrowLeftRight className="h-4 w-4" />
                              </Button>
                            )}
                            {editingMedNameIndex !== medIndex && (med.ID_Medicament || med.name) && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => setEditingMedNameIndex(medIndex)}
                                title="Modifier le nom du médicament"
                                className="h-9 w-9 flex-shrink-0 text-blue-600 hover:bg-blue-50"
                              >
                                <Edit3 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                          <div className="space-y-2 mb-2 p-2 bg-blue-50/30 rounded-lg border border-blue-100">
                            {/* Time of day with per-time units */}
                            <div className="grid grid-cols-3 gap-2 p-3 bg-white rounded-lg border-2 border-blue-200 shadow-sm">
                              {TIME_ORDER.map(time => {
                                const { doses, mealTiming } = parseMedFrequence(med.pivot.frequence || '')
                                const isInj = isInjType(med)
                                const dose = doses.find(d => d.time === time)
                                const active = !!dose
                                const toggle = () => {
                                  const next = active ? doses.filter(d => d.time !== time) : [...doses, { time, units: '' }]
                                  updateMedication(medIndex, 'frequence', buildMedFrequence(next, mealTiming))
                                }
                                const setUnits = (raw: string) => {
                                  // Comma is the internal dose separator, so use a dot for decimals (1,5 -> 1.5).
                                  const units = normalizeDoseInput(raw)
                                  updateMedication(medIndex, 'frequence', buildMedFrequence(doses.map(d => d.time === time ? { ...d, units } : d), mealTiming))
                                }
                                return (
                                  <div key={time} className="flex flex-col gap-1">
                                    <button
                                      type="button"
                                      onClick={toggle}
                                      className={cn(
                                        "flex items-center gap-1.5 px-2 py-1.5 rounded-md transition-colors",
                                        active ? "bg-blue-100" : "hover:bg-blue-50",
                                      )}
                                    >
                                      <span className={cn(
                                        "flex h-4 w-4 items-center justify-center rounded border transition-colors",
                                        active ? "border-blue-600 bg-blue-600 text-white" : "border-blue-300 bg-white",
                                      )}>
                                        {active && <Check className="h-3 w-3" />}
                                      </span>
                                      <span className="text-xs font-semibold text-blue-700 select-none">{time}</span>
                                    </button>
                                    {active && (
                                      <div className="flex items-center gap-1 px-1">
                                        <Input
                                          type="text"
                                          inputMode="decimal"
                                          list={`dose-opts-${medIndex}-${time}`}
                                          value={dose!.units}
                                          onChange={(e) => setUnits(e.target.value)}
                                          placeholder="1"
                                          title="Nombre à prendre (ex : 1/4, 1/2, 3/4, 1, 2)"
                                          className="h-7 text-[10px] text-center px-1 border-blue-200 w-full"
                                        />
                                        <datalist id={`dose-opts-${medIndex}-${time}`}>
                                          <option value="1/4" />
                                          <option value="1/2" />
                                          <option value="3/4" />
                                          <option value="1" />
                                          <option value="1.5" />
                                          <option value="2" />
                                          <option value="3" />
                                        </datalist>
                                        {/* The unit that will print — the doctor's choice, else derived. */}
                                        <span className="text-[10px] text-blue-600 font-medium whitespace-nowrap">{resolveDoseUnit(med)}</span>
                                      </div>
                                    )}
                                  </div>
                                )
                              })}
                            </div>

                            {/* Meal timing (applies to all times) + optional delay for avant/après */}
                            {(() => {
                              const { doses, mealTiming } = parseMedFrequence(med.pivot.frequence || '')
                              if (doses.length === 0) return null
                              const { base, offset } = parseMealTiming(mealTiming)
                              const setBase = (m: string) => {
                                const newBase = base === m ? '' : m
                                const newOffset = newBase === 'pendant repas' ? '' : offset
                                updateMedication(medIndex, 'frequence', buildMedFrequence(doses, buildMealTiming(newBase, newOffset)))
                              }
                              const setOffset = (o: string) =>
                                updateMedication(medIndex, 'frequence', buildMedFrequence(doses, buildMealTiming(base, o)))
                              const showOffset = base === 'avant repas' || base === 'après repas'
                              return (
                                <>
                                  <div className="grid grid-cols-3 gap-1">
                                    {MEAL_TIMINGS.map(m => (
                                      <button
                                        key={m}
                                        type="button"
                                        onClick={() => setBase(m)}
                                        className={cn(
                                          "rounded-md border py-1 text-[10px] font-medium capitalize transition-colors",
                                          base === m
                                            ? "border-blue-400 bg-blue-100 text-blue-700"
                                            : "border-blue-200 bg-white text-gray-500 hover:bg-blue-50",
                                        )}
                                      >
                                        {m.replace(' repas', '')}
                                      </button>
                                    ))}
                                  </div>
                                  {showOffset && (
                                    <div className="flex items-center gap-1 mt-1">
                                      <span className="text-[10px] text-blue-600 font-medium whitespace-nowrap">
                                        Combien {base === 'avant repas' ? 'avant' : 'après'} ?
                                      </span>
                                      <Input
                                        type="text"
                                        list={`meal-offset-${medIndex}`}
                                        value={offset}
                                        onChange={(e) => setOffset(e.target.value)}
                                        placeholder="1h"
                                        title="Délai avant/après le repas (optionnel), ex : 1h, 2h, 30min"
                                        className="h-7 text-[10px] text-center px-1 border-blue-200 w-16"
                                      />
                                      <datalist id={`meal-offset-${medIndex}`}>
                                        <option value="30min" />
                                        <option value="1h" />
                                        <option value="2h" />
                                      </datalist>
                                    </div>
                                  )}
                                </>
                              )
                            })()}

                            {/* Duration, and the dose unit next to it */}
                            {(() => {
                              const memoKey = `${activeOrd}-${medIndex}`
                              const storedUnit = med.pivot.duree?.match(/(jours|mois)/)?.[1]
                              const dureeUnit = storedUnit || dureeUnitMemo.current[memoKey] || "jours"
                              // `?? ""`, not `|| ""`: a duration of 0 is a real value.
                              const dureeNumber = med.pivot.duree?.match(/\d+/)?.[0] ?? ""
                              const autoUnit = resolveDoseUnit({ ...med, pivot: { ...med.pivot, unite: "" } })
                              const setDuree = (digits: string, unit: string) => {
                                dureeUnitMemo.current[memoKey] = unit
                                updateMedication(medIndex, "duree", digits !== "" ? `${digits} ${unit}` : "")
                              }
                              return (
                                <div className="flex items-center gap-1">
                                  <Input
                                    type="number"
                                    min={0}
                                    step={1}
                                    inputMode="numeric"
                                    value={dureeNumber}
                                    onKeyDown={(e) => {
                                      // The box used to accept "-" ("-1 mois" is in the data) and
                                      // "e"/"." — none of which is a duration.
                                      if (["-", "+", "e", "E", ".", ","].includes(e.key)) e.preventDefault()
                                    }}
                                    onChange={(e) => {
                                      // Digits only, leading zeros folded ("05" -> "5") but 0 kept.
                                      const digits = e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "")
                                      setDuree(digits, dureeUnit)
                                    }}
                                    placeholder="D"
                                    title="Durée — 0 ou vide : pas de durée sur l'ordonnance"
                                    className="h-7 text-[10px] w-12 px-1 border-blue-200"
                                  />
                                  <select
                                    value={dureeUnit}
                                    onChange={(e) => setDuree(dureeNumber, e.target.value)}
                                    title="Unité de durée"
                                    className="h-7 text-[10px] border border-blue-200 rounded px-1 flex-1 bg-white text-blue-700"
                                  >
                                    <option value="jours">jours</option>
                                    <option value="mois">mois</option>
                                  </select>
                                  <select
                                    value={med.pivot.unite || ""}
                                    onChange={(e) => updateMedication(medIndex, "unite", e.target.value)}
                                    title="Unité de la dose imprimée sur l'ordonnance (cp, UI, ml…)"
                                    className="h-7 text-[10px] border border-blue-200 rounded px-1 w-28 bg-white text-blue-700"
                                  >
                                    {DOSE_UNITS.map((u) => (
                                      <option key={u.value || "auto"} value={u.value}>
                                        {u.value ? u.label : `Auto (${autoUnit})`}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )
                            })()}
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeMedication(medIndex)}
                            className="w-full h-6 text-red-500 hover:text-red-700 hover:bg-red-50 text-xs"
                          >
                            <Trash2 className="w-3 h-3 mr-1" /> Supprimer
                          </Button>
                        </div>
                      ))}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={addMedication}
                      className="w-full bg-blue-50 text-blue-600 border-blue-100 hover:bg-blue-100 h-9 text-sm"
                    >
                      <Plus className="w-4 h-4 mr-2" />
                      Ajouter Médicament
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="bg-gradient-to-r from-blue-50 to-blue-50 py-4">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-lg text-blue-700 flex items-center">
                      <Flask className="w-5 h-5 mr-3" />
                      Analyses
                      {analyses.length > 0 && (
                        <Badge className="ml-2 bg-blue-100 text-blue-700 border-0">{analyses.length}</Badge>
                      )}
                    </CardTitle>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs bg-green-500 text-white hover:bg-green-600"
                      onClick={() => setShowAnalysePreview(true)}
                    >
                      <Print className="w-3 h-3 mr-1" />
                      Imprimer
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="p-4">
                  {/* Analysis-request tabs — one RDV can have several demandes d'analyses */}
                  <div className="flex items-center gap-1.5 flex-wrap mb-3 pb-3 border-b">
                    {analysesAll.map((list, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setActiveAnalyse(i)}
                        className={cn(
                          "group flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold border transition-colors",
                          activeAnalyse === i
                            ? "border-blue-500 bg-blue-600 text-white"
                            : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50",
                        )}
                      >
                        <span>Demande {i + 1}</span>
                        {list.length > 0 && (
                          <span className={cn(
                            "rounded-full px-1.5 text-[10px]",
                            activeAnalyse === i ? "bg-white/25 text-white" : "bg-gray-100 text-gray-500",
                          )}>{list.length}</span>
                        )}
                        {analysesAll.length > 1 && (
                          <span
                            role="button"
                            tabIndex={-1}
                            onClick={(e) => { e.stopPropagation(); removeAnalyseRequest(i) }}
                            title="Supprimer cette demande"
                            className={cn(
                              "ml-0.5 rounded p-0.5 hover:bg-red-100 hover:text-red-600",
                              activeAnalyse === i ? "text-white/80" : "text-gray-400",
                            )}
                          >
                            <Trash2 className="h-3 w-3" />
                          </span>
                        )}
                      </button>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs border-dashed"
                      onClick={addAnalyseRequest}
                    >
                      <Plus className="w-3 h-3 mr-1" />
                      Demande
                    </Button>
                  </div>
                  <div className="space-y-3">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                      <Input
                        placeholder="Rechercher une analyse..."
                        value={analysisSearchQuery}
                        onChange={(e) => setAnalysisSearchQuery(e.target.value)}
                        className="pl-9 h-9 border-blue-200 focus-visible:ring-blue-500"
                      />
                    </div>
                    <div className="max-h-[460px] overflow-y-auto rounded-lg border border-blue-100 p-1 grid grid-cols-1 sm:grid-cols-2 gap-1">
                      {sortedFilteredAnalyses.length === 0 ? (
                        <p className="col-span-full text-center text-sm text-gray-400 py-6">Aucune analyse trouvée</p>
                      ) : (
                        sortedFilteredAnalyses.map((availableAnalysis) => {
                          const isChecked = analyses.some(
                            a => a.ID_Analyse.toString() === availableAnalysis.ID_Analyse.toString()
                          )
                          return (
                            <div
                              key={availableAnalysis.ID_Analyse}
                              onClick={() => toggleAnalysis(availableAnalysis)}
                              className={cn(
                                "flex items-center gap-2 px-3 py-2 rounded-md cursor-pointer transition-colors select-none",
                                isChecked ? "bg-blue-50" : "hover:bg-gray-50"
                              )}
                            >
                              <div className={cn(
                                "w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors",
                                isChecked ? "bg-blue-500 border-blue-500" : "border-gray-300 bg-white"
                              )}>
                                {isChecked && <Check className="h-3 w-3 text-white" />}
                              </div>
                              <span className={cn(
                                "text-sm flex-1",
                                isChecked ? "text-blue-800 font-medium" : "text-gray-700"
                              )}>
                                {availableAnalysis.type_analyse}
                              </span>
                              {availableAnalysis.is_favorite && (
                                <Star className="w-3 h-3 fill-yellow-400 text-yellow-400 flex-shrink-0" />
                              )}
                              {availableAnalysis.departement && (
                                <span className="text-xs text-gray-400">{availableAnalysis.departement}</span>
                              )}
                            </div>
                          )
                        })
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </ResizablePanel>

          <ResizableHandle withHandle className="w-1.5 bg-blue-100 hover:bg-blue-300 cursor-col-resize transition-colors" />

          {/* RIGHT PANEL */}
          <ResizablePanel defaultSize={25} minSize={20}>
            <div className="h-full overflow-y-auto space-y-6 pl-2">
              {lastAppointment ? (
                <Card className="border-l-4 border-l-blue-500 h-full">
                  <CardHeader className="bg-gradient-to-r from-blue-50 to-blue-50 py-4">
                    <CardTitle className="text-lg text-blue-700 flex items-center">
                      <History className="w-5 h-5 mr-3" />
                      Rendez-vous précédent
                    </CardTitle>
                    <p className="text-xs text-gray-500 ml-8">{lastAppointment.date}</p>
                  </CardHeader>
                  <CardContent className="p-4">
                    {/* The vital signs and the custom measures count as data.
                        This test used to look only at the case description,
                        the medicines and the analyses, so a visit that recorded
                        a weight, a pulse, a tension and a glycémie printed
                        "Aucune donnée disponible." — and because this is a
                        ternary, the block that would have displayed them never
                        rendered. The data was there and the panel denied it. */}
                    {!lastAppointment.case_description &&
                      (!lastAppointment.medicaments || lastAppointment.medicaments.length === 0) &&
                      (!lastAppointment.analyses || lastAppointment.analyses.length === 0) &&
                      !lastAppointment.tall &&
                      !lastAppointment.weight &&
                      !lastAppointment.temperature &&
                      !lastAppointment.pulse &&
                      !lastAppointment.blood_pressure &&
                      (!lastAppointment.custom_measures_values ||
                        Object.keys(lastAppointment.custom_measures_values).length === 0) ? (
                      <div className="text-center py-8 text-gray-500">
                        <p className="text-sm">Aucune donnée disponible.</p>
                      </div>
                    ) : (
                      <div className="text-sm text-gray-600 space-y-4">
                        {lastAppointment.case_description && (
                          <div className="p-3 bg-gray-50 rounded border">
                            <div className="flex justify-between items-start mb-1">
                              <strong className="block text-gray-800">Description du Cas:</strong>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={copyCaseDescriptionFromLast}
                                className="h-6 w-6 p-0 text-green-600 hover:bg-green-50"
                                title="Copier la description"
                              >
                                <Plus className="w-4 h-4" />
                              </Button>
                            </div>
                            <p className="whitespace-pre-wrap">{lastAppointment.case_description}</p>
                          </div>
                        )}

                        {(lastAppointment.tall || lastAppointment.weight || lastAppointment.temperature || lastAppointment.pulse || lastAppointment.blood_pressure || (lastAppointment.custom_measures_values && Object.keys(lastAppointment.custom_measures_values).length > 0)) && (
                          <div className="p-3 bg-blue-50/50 rounded border border-blue-100">
                            <strong className="block text-blue-800 mb-2">Constantes vitales:</strong>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              {lastAppointment.tall && <div><span className="text-gray-500">Taille:</span> <span className="font-medium text-gray-900">{lastAppointment.tall} cm</span></div>}
                              {lastAppointment.weight && <div><span className="text-gray-500">Poids:</span> <span className="font-medium text-gray-900">{lastAppointment.weight} kg</span></div>}
                              {lastAppointment.temperature && <div><span className="text-gray-500">Temp:</span> <span className="font-medium text-gray-900">{lastAppointment.temperature} °C</span></div>}
                              {lastAppointment.pulse && <div><span className="text-gray-500">Pouls:</span> <span className="font-medium text-gray-900">{lastAppointment.pulse} bpm</span></div>}
                              {lastAppointment.blood_pressure && <div><span className="text-gray-500">Tension:</span> <span className="font-medium text-gray-900">{lastAppointment.blood_pressure}</span></div>}

                              {lastAppointment.custom_measures_values && Object.entries(lastAppointment.custom_measures_values).map(([mName, mValue]) => (
                                mValue && <div key={mName}><span className="text-gray-500">{mName}:</span> <span className="font-medium text-gray-900">{String(mValue)}</span></div>
                              ))}
                            </div>
                          </div>
                        )}
                        {lastAppointment.medicaments && lastAppointment.medicaments.length > 0 && (
                          <div>
                            <strong className="block mb-2 text-gray-800">Médicaments:</strong>
                            <div className="space-y-2">
                              {lastAppointment.medicaments.map((med) => (
                                <div key={med.id} className="flex flex-col bg-white p-2 rounded border shadow-sm">
                                  <div className="flex justify-between items-start">
                                    <span className="font-medium text-gray-900">{med.name}</span>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => copyMedicamentFromLast(med)}
                                      className="h-6 w-6 p-0 text-green-600 hover:bg-green-50"
                                      title="Copier"
                                    >
                                      <Plus className="w-4 h-4" />
                                    </Button>
                                  </div>
                                  <span className="text-xs text-blue-600 font-medium mt-1">
                                    {(() => {
                                      const times = med.frequence ? med.frequence.split(',').filter(t => t.trim()) : []
                                      const meal = med.dosage || ""
                                      // Same rule as the printout: 0 or blank means no duration.
                                      const dur = printableDuration(med.duree)

                                      let text = "1 comprimé"
                                      if (times.length > 0) text += ` ${times.map(t => t.toLowerCase()).join(', ')}`
                                      if (meal) text += `, ${meal.toLowerCase()}`
                                      if (dur) text += `, pendant ${dur}`

                                      return text
                                    })()}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {lastAppointment.analyses && lastAppointment.analyses.length > 0 && (
                          <div>
                            <strong className="block mb-2 text-gray-800">Analyses:</strong>
                            <div className="space-y-2">
                              {lastAppointment.analyses.map((analysis) => (
                                <div
                                  key={analysis.id}
                                  className="flex items-center justify-between bg-white p-2 rounded border shadow-sm"
                                >
                                  <span>{analysis.name}</span>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => copyAnalysisFromLast(analysis)}
                                    className="h-6 w-6 p-0 text-green-600 hover:bg-green-50"
                                    title="Copier"
                                  >
                                    <Plus className="w-4 h-4" />
                                  </Button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card className="h-full border-dashed">
                  <CardContent className="flex items-center justify-center h-full min-h-[200px] text-gray-400">
                    <p>Aucun rendez-vous précédent</p>
                  </CardContent>
                </Card>
              )}
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>

        {/* Mobile/Tablet layout */}
        <div className="xl:hidden mb-6 p-4 bg-blue-50 border border-blue-200 rounded-lg text-center">
          <p className="text-sm text-blue-700">Interface optimisée pour grand écran. Veuillez agrandir votre fenêtre.</p>
        </div>

        <div className="flex justify-end items-center space-x-4 mt-6 pb-8">
          {/* Auto-save status — the doctor doesn't need to click to save. */}
          <span className="text-xs text-gray-400 flex items-center gap-1.5" aria-live="polite">
            {autoSaving ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                Enregistrement automatique…
              </>
            ) : lastSavedAt ? (
              <>
                <Check className="w-3 h-3 text-green-500" />
                Enregistré automatiquement
              </>
            ) : null}
          </span>
          <Button type="button" variant="outline" onClick={() => router.push("/medecin")}>
            Retour
          </Button>
          <Button type="submit" className="bg-blue-600 hover:bg-blue-700" disabled={saving}>
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Sauvegarde...
              </>
            ) : (
              <>
                <Save className="w-4 h-4 mr-2" />
                Sauvegarder
              </>
            )}
          </Button>
        </div>
      </form>

      <OrdonnancePrintPreview
        open={showPrintPreview}
        onOpenChange={setShowPrintPreview}
        layout={(caseConfig as any).ordonnance_layout || null}
        background={(caseConfig as any).ordonnance_background || null}
        patientName={
          appointment?.patient?.last_name && appointment?.patient?.first_name
            ? formatName(appointment.patient.first_name, appointment.patient.last_name)
            : (appointment?.patient as any)?.name || "Patient"
        }
        dateStr={new Date(appointment?.appointment_date || Date.now()).toLocaleDateString("fr-FR", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
        medicationsHTML={medications.filter(isFilledMed).map(getMedicationHTML).join("")}
      />

      {/* Analyses print preview — reuses the ordonnance preview with the analyses
          layout (placement + show/hide) and the analyses list as its content. */}
      <OrdonnancePrintPreview
        open={showAnalysePreview}
        onOpenChange={setShowAnalysePreview}
        layout={(caseConfig as any).analyse_layout || (caseConfig as any).ordonnance_layout || null}
        background={(caseConfig as any).analyse_background || (caseConfig as any).ordonnance_background || null}
        patientName={
          appointment?.patient?.last_name && appointment?.patient?.first_name
            ? formatName(appointment.patient.first_name, appointment.patient.last_name)
            : (appointment?.patient as any)?.name || "Patient"
        }
        dateStr={new Date(appointment?.appointment_date || Date.now()).toLocaleDateString("fr-FR", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
        medicationsHTML={
          `<div style="font-weight:bold;margin-bottom:6px;border-bottom:1px solid #000;padding-bottom:4px;">Prière de faire SVP</div>` +
          (analyses.length > 0
            ? analyses.map((a) => `<div style="margin-bottom:6px;">• ${escapeHtml(a.name || "Analyse")}</div>`).join("")
            : `<div style="color:#999;">Aucune analyse demandée</div>`)
        }
      />

      <FacturePrintPreview
        open={showFacturePreview}
        onOpenChange={setShowFacturePreview}
        layout={(caseConfig as any).facture_layout || null}
        background={(caseConfig as any).facture_background || null}
        patientName={
          appointment?.patient?.last_name && appointment?.patient?.first_name
            ? formatName(appointment.patient.first_name, appointment.patient.last_name)
            : (appointment?.patient as any)?.name || "Patient"
        }
        dateStr={new Date(appointment?.appointment_date || Date.now()).toLocaleDateString("fr-FR", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
        acts={selectedActs.map((name) => ({
          name,
          price: actPriceOf(name),
        }))}
        total={appointment?.payement ?? totalActsPrice}
        header={{
          practiceName: (caseConfig as any).practice_name,
          specialization: (caseConfig as any).specialization,
          address: (caseConfig as any).address,
          phone: (caseConfig as any).phone,
          city: (caseConfig as any).practice_city,
        }}
      />

      {/* Équivalents du médicament prescrit, avec l'écart de prix. */}
      <MedicamentEquivalentsDialog
        open={equivalentsTarget !== null}
        onOpenChange={(open) => {
          if (!open) setEquivalentsTarget(null)
        }}
        medicamentId={equivalentsTarget?.id ?? null}
        medicamentName={equivalentsTarget?.name ?? ""}
        onReplace={(choice) => {
          if (equivalentsTarget) replaceWithEquivalent(equivalentsTarget.index, choice)
        }}
      />
    </div>
  )
}

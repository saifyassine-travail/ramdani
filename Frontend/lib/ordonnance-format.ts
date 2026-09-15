// Shared ordonnance medication formatting — the ONE implementation of how a
// prescription line is printed.
//
// The appointment page, the standalone ordonnance page and the patient-file
// quick print each used to carry their own copy of this code. They drifted,
// and a fix made in one place never reached the others, so the same
// prescription could print differently depending on where it was printed
// from. Every print path now imports from here.

export const TIME_ORDER = ["Matin", "Midi", "Soir"] as const
export const MEAL_TIMINGS = ["avant repas", "pendant repas", "après repas"] as const

export interface MedDose {
  time: string
  units: string
}

export interface OrdMed {
  name?: string
  type?: string
  type_category?: string
  pivot?: {
    frequence?: string | null
    duree?: string | number | null
    dosage?: string | null
    /** Unit the doctor picked for the dose (cp, UI, ml…). Empty = derived from the form. */
    unite?: string | null
  }
}

/**
 * Units a doctor can pick for a dose, next to the duration. The first entry,
 * "", means "derive it from the medicine's form", which is what every line
 * did before this choice existed, so old prescriptions print unchanged.
 */
export const DOSE_UNITS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "Auto" },
  { value: "cp", label: "cp" },
  { value: "gél", label: "gél" },
  { value: "sachet", label: "sachet" },
  { value: "UI", label: "UI" },
  { value: "ml", label: "ml" },
  { value: "mg", label: "mg" },
  { value: "gouttes", label: "gouttes" },
  { value: "c. à café", label: "c. à café" },
  { value: "c. à soupe", label: "c. à soupe" },
  { value: "amp", label: "amp" },
  { value: "inj", label: "inj" },
  { value: "supp", label: "supp" },
  { value: "bouffée", label: "bouffée" },
  { value: "pulvérisation", label: "pulvérisation" },
  { value: "patch", label: "patch" },
  { value: "application", label: "application" },
  { value: "fois", label: "fois" },
]

export function isInjType(med: { type?: string; type_category?: string; name?: string }): boolean {
  const src = `${med.type_category || ""} ${med.type || ""} ${med.name || ""}`.toLowerCase()
  // Insulins (tagged "[Ins]" in the catalog) and any injectable/parenteral form
  // are dosed in international units (UI), not counted like tablets.
  return (
    src.includes("injectable") ||
    src.includes("injection") ||
    src.includes("parenteral") ||
    src.includes("parentéral") ||
    src.includes("insulin") ||
    src.includes("[ins]")
  )
}

/** Normalise a dose as typed: French comma to dot, and ",5"/".5" to "0.5". */
export function normalizeDoseInput(raw: string): string {
  let s = String(raw ?? "").trim().replace(",", ".")
  // A leading decimal point would otherwise fail the dose pattern and be
  // mistaken for meal-timing text, printing "1 cp" instead of a half.
  if (/^\.\d/.test(s)) s = "0" + s
  return s
}

const DOSE_PATTERN = /^\d+(?:\.\d*)?$|^\.\d+$|^\d+\/\d*$/

// Parse "Matin:2,Midi:1,Soir:2;après repas" into per-time units + one meal timing.
// Stays tolerant of the legacy "Matin:après repas" / "Matin:2:après repas" formats.
export function parseMedFrequence(frequence: string): { doses: MedDose[]; mealTiming: string } {
  if (!frequence) return { doses: [], mealTiming: "" }
  let mealTiming = ""
  let dosePart = frequence
  const semiIdx = frequence.indexOf(";")
  if (semiIdx >= 0) {
    dosePart = frequence.slice(0, semiIdx)
    mealTiming = frequence.slice(semiIdx + 1).trim()
  }
  const doses = dosePart
    .split(",")
    .map((part) => {
      const seg = part.split(":")
      const time = (seg[0] || "").trim()
      let units = (seg[1] || "").trim()
      const looksLikeDose = DOSE_PATTERN.test(units)
      if (units && !looksLikeDose) {
        if (!mealTiming) mealTiming = units
        units = ""
      }
      if (seg.length >= 3 && !mealTiming) mealTiming = seg.slice(2).join(":").trim()
      return { time, units }
    })
    .filter((d) => (TIME_ORDER as readonly string[]).includes(d.time))
  return { doses, mealTiming }
}

export function buildMedFrequence(doses: MedDose[], mealTiming: string): string {
  const sorted = [...doses].sort(
    (a, b) => TIME_ORDER.indexOf(a.time as any) - TIME_ORDER.indexOf(b.time as any),
  )
  const dosePart = sorted.map((d) => `${d.time}:${d.units}`).join(",")
  return mealTiming ? `${dosePart};${mealTiming}` : dosePart
}

// The meal timing can carry an optional offset, stored/printed as "1h avant repas"
// or "2h après repas". "pendant repas" never has an offset.
export function parseMealTiming(mealTiming: string): { base: string; offset: string } {
  const mt = (mealTiming || "").trim()
  if (!mt) return { base: "", offset: "" }
  for (const base of MEAL_TIMINGS) {
    if (mt === base) return { base, offset: "" }
    if (mt.endsWith(base)) return { base, offset: mt.slice(0, mt.length - base.length).trim() }
  }
  return { base: mt, offset: "" }
}

export function buildMealTiming(base: string, offset: string): string {
  if (!base) return ""
  const o = (offset || "").trim()
  if (!o || base === "pendant repas") return base
  return `${o} ${base}`
}

// 1.5 -> "1 et demi", 1/2 -> "un demi", 3/4 -> "trois quarts", etc.
// Unrecognised values, including 0, are returned as typed.
export function formatDoseQty(raw: string): string {
  const s = String(raw ?? "").trim()
  if (!s) return "1"
  let whole = 0
  let frac = 0
  const fr = s.match(/^(\d+)\/(\d+)$/)
  if (fr) {
    const den = Number(fr[2])
    if (!den) return s
    const val = Number(fr[1]) / den
    whole = Math.floor(val)
    frac = +(val - whole).toFixed(2)
  } else {
    const n = parseFloat(s.replace(",", "."))
    if (isNaN(n)) return s
    whole = Math.floor(n)
    frac = +(n - whole).toFixed(2)
  }
  const word = frac === 0.5 ? "demi" : frac === 0.25 ? "quart" : frac === 0.75 ? "trois quarts" : null
  if (!word) return s
  if (whole === 0) return word === "trois quarts" ? "trois quarts" : `un ${word}`
  return `${whole} et ${word}`
}

// Short pharmaceutical-form label (cp, sirop, inj, ...).
export function getMedTypeLabel(med: { type?: string; type_category?: string; name?: string }): string {
  const cat = (med.type_category || "").toLowerCase()
  const raw = (med.type || "").toLowerCase()
  const src = cat || raw
  if (!src) {
    const name = med.name || ""
    const hasComma = name.includes(",")
    const afterComma = name.split(",").pop()?.trim().toLowerCase() || ""
    if (afterComma.includes("comprim")) return "cp"
    if (afterComma.includes("sirop")) return "sirop"
    if (afterComma.includes("gélule") || afterComma.includes("gelule") || afterComma.includes("capsule")) return "gél"
    if (afterComma.includes("gel")) return "fois"
    if (afterComma.includes("inject") || afterComma.includes("solution inj")) return "inj"
    return hasComma ? afterComma.split(" ")[0] || "cp" : "cp"
  }
  if (src.includes("comprim")) return "cp"
  if (src.includes("sirop")) return "sirop"
  if (src.includes("gelule") || src.includes("gélule") || src.includes("capsule")) return "gél"
  if (src.includes("gel")) return "fois"
  if (src.includes("suspension injectable")) return "susp inj"
  if (src.includes("injectable") || src.includes("injection")) return "inj"
  if (src.includes("perfusion")) return "perf"
  if (src.includes("solution")) return "sol"
  if (src.includes("suspension")) return "susp"
  if (src.includes("sachet")) return "sachet"
  if (src.includes("creme") || src.includes("crème") || src.includes("pommade")) return "crème"
  if (src.includes("spray") || src.includes("aerosol") || src.includes("aérosol")) return "spray"
  if (src.includes("suppositoire")) return "supp"
  if (src.includes("goutte") || src.includes("collyre")) return "gouttes"
  if (src.includes("patch")) return "patch"
  if (src.includes("poudre")) return "pdr"
  if (src.includes("lotion")) return "lotion"
  return cat.split(" ")[0] || raw.split(" ")[0] || "cp"
}

/** The unit printed after a dose: the doctor's choice, else derived from the form. */
export function resolveDoseUnit(med: OrdMed): string {
  const chosen = (med.pivot?.unite || "").trim()
  if (chosen) return chosen
  const typeLabel = getMedTypeLabel(med)
  const isInj = isInjType(med) || typeLabel === "inj" || typeLabel === "susp inj"
  return isInj ? "UI" : typeLabel
}

/**
 * First words of the pharmaceutical-form segment in catalogue names
 * ("AMOXIL 1 G, Comprimé dispersible"). Built from the words that actually
 * follow the comma across the 4 243 distinct names in the catalogue and the
 * national reference base.
 */
const FORM_WORDS = [
  "comprim", "gélule", "gelule", "capsule", "sirop", "solution", "soluté", "solute",
  "suspension", "poudre", "sachet", "collyre", "suppositoire", "crème", "creme",
  "gel", "pommade", "injectable", "ampoule", "microgranule", "pastille",
  "lyophilisat", "concentré", "concentre", "ovule", "goutte", "émulsion", "emulsion",
  "spray", "granul", "dispositif", "flacon", "seringue", "lait", "dragée", "dragee",
  "bain", "hygiène", "hygiene", "lotion", "shampooing", "shampoing", "patch",
  "aérosol", "aerosol", "pâte", "pate", "film", "implant", "stylo", "cartouche",
  "tube", "liquide", "mousse", "vernis", "comprimés", "gommes", "gomme", "baume",
  "savon", "huile", "pulvérisation", "pulverisation", "cataplasme", "lingette",
  "compresse", "pansement", "tampon", "dentifrice", "bain de bouche", "inhalation",
  "poche", "kit", "trousse", "pellicule", "orodispersible", "effervescent",
  "lyoc", "préparation", "preparation", "créme", "unidose", "stick", "vaccin",
  "fiole", "microlavement", "boisson",
  // Deliberately NOT here: abbreviations such as "cp", "sol", "gél". They are
  // what a doctor types when editing a line (", cp matin et soir"), and
  // matching them would silently drop that edit from the printout.
]

function isFormSegment(segment: string): boolean {
  const s = segment.trim().toLowerCase()
  if (!s) return true // an empty segment is a stray trailing comma
  return FORM_WORDS.some((w) => s.startsWith(w))
}

/**
 * The medicine name as it should appear on the ordonnance.
 *
 * This used to be `name.split(",")[0]` — keep everything before the first
 * comma. Two bugs followed:
 *
 *  - A French decimal comma is a comma. "AXILOX 0,5 %, Collyre" printed
 *    "AXILOX 0"; "CHLORURE DE SODIUM 0,9 %" printed "CHLORURE DE SODIUM 0";
 *    "AUGMENTIN ENFANT 500 MG / 62,5 MG" printed "… / 62". The dose was cut
 *    off the prescription.
 *  - A name the doctor edited lost everything typed after a comma, so the
 *    edit never reached the printout.
 *
 * Now the name is split only on commas that are not between two digits, the
 * catalogue's form segment ("Comprimé pelliculé", "Solution injectable") is
 * dropped, and every other segment — including anything the doctor added —
 * is kept. The first segment is always kept, so a free-typed name that happens
 * to start with a form word ("Sirop contre la toux") is never erased.
 */
export function printableMedName(name: string | undefined | null): string {
  const full = String(name ?? "").trim()
  if (!full) return ""
  const segments = full.split(/(?<!\d),|,(?!\d)/)
  const kept = segments.filter((seg, i) => i === 0 || !isFormSegment(seg))
  const result = kept
    .map((s) => s.trim())
    .filter(Boolean)
    .join(", ")
  return result || full
}

/**
 * The duration clause's value, or "" when there is none to print.
 * A duration of 0 is printed: the old `if (duration)` check treated a
 * numeric 0 as "no duration". A negative one is a typing slip — the number
 * box used to accept a minus sign, and "-1 mois" is in the data — so it is
 * never printed.
 */
export function printableDuration(duree: string | number | null | undefined): string {
  if (duree === null || duree === undefined) return ""
  const s = String(duree).trim()
  if (!s || s.startsWith("-")) return ""
  return s
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/** The posology line: "1 cp matin, 1 cp soir, après repas, pendant 3 mois". */
export function formatPosology(med: OrdMed): string {
  const { doses, mealTiming } = parseMedFrequence(med.pivot?.frequence || "")
  const unit = resolveDoseUnit(med)
  const parts = doses.map((d) => `${formatDoseQty(d.units || "1")} ${unit} ${d.time.toLowerCase()}`)
  if (mealTiming) parts.push(mealTiming)
  const duration = printableDuration(med.pivot?.duree)
  if (duration) parts.push(`pendant ${duration}`)
  return parts.join(", ")
}

// One medication block for the ordonnance (name + posology), 1-based numbered.
export function getMedicationHTML(med: OrdMed, index: number): string {
  // Names and posology are free text now (a doctor can rename a line), so
  // they are escaped: a "<" in a name used to break the printed page.
  const name = escapeHtml(printableMedName(med.name) || "Médicament")
  const posology = escapeHtml(formatPosology(med))
  return `<div style="margin-bottom:16px;"><div style="font-weight:bold;margin-bottom:1px;">${index + 1} - ${name} :</div><div style="padding-left:30px;line-height:1.9;">${posology}</div></div>`
}

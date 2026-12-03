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
  /** True while a line's name has been edited by the doctor in this session. */
  custom?: boolean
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

/** Compare two form descriptions ignoring case, accents and spacing. */
function formKey(s: string | null | undefined): string {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, "")
}

/**
 * The medicine name as it should appear on the ordonnance.
 *
 * History of this rule, because both earlier versions were wrong:
 *
 *  1. `name.split(",")[0]` — keep what precedes the first comma. A French
 *     decimal comma is a comma, so "AXILOX 0,5 %, Collyre" printed "AXILOX 0",
 *     and anything a doctor typed after a comma was dropped.
 *  2. Drop every segment that STARTS with a form word. That kept decimals, but
 *     a doctor who edited "D-CURE 25000 UI, Ampoule buvable" by typing straight
 *     after it — "…Ampoule buvable chaque semaine puis chaque deux semaines" —
 *     lost the whole edit, because the segment still began with "Ampoule".
 *
 * Now nothing is guessed from the words. The only thing ever removed is a
 * trailing segment that is EXACTLY the medicine's catalogue form (`type`, from
 * the national base). That holds for 4 954 of the 4 957 catalogue names that
 * have a form, so catalogue lines still print cleanly as "AXILOX 0,5 %".
 * Anything else is printed as written:
 *  - a name the doctor edited (`edited`), in full, whatever it contains;
 *  - a line with no known form (free-typed drugs, practice entries such as
 *    "D-CURE 25000 UI, Ampoule buvable 1 AMP par 15 jours"), in full;
 *  - a catalogue name whose last segment was changed, in full.
 * Commas between two digits are never treated as separators.
 */
export function printableMedName(
  name: string | undefined | null,
  opts: { form?: string | null; edited?: boolean } = {},
): string {
  const full = String(name ?? "").trim().replace(/[\s,]+$/, "")
  if (!full) return ""
  if (opts.edited) return full
  const form = formKey(opts.form)
  if (!form) return full

  const segments = full.split(/(?<!\d),|,(?!\d)/).map((seg) => seg.trim())
  while (segments.length > 1 && (segments[segments.length - 1] === "" || formKey(segments[segments.length - 1]) === form)) {
    segments.pop()
  }
  return segments.filter(Boolean).join(", ") || full
}

/**
 * The duration clause's value, or "" when the "pendant …" clause should be
 * left off the ordonnance.
 *
 * A duration of 0 means "no duration": new lines start at "3 mois", and
 * setting the number to 0 is how a doctor keeps the clause off a prescription
 * where it does not apply — "pendant 0 jours" is meaningless on paper. A
 * negative duration is a typing slip ("-1 mois" exists in the data) and is
 * never printed either.
 */
export function printableDuration(duree: string | number | null | undefined): string {
  if (duree === null || duree === undefined) return ""
  const s = String(duree).trim()
  if (!s || s.startsWith("-")) return ""
  const lead = s.match(/^(\d+(?:[.,]\d+)?)/)
  if (lead && parseFloat(lead[1].replace(",", ".")) === 0) return ""
  return s
}

/**
 * Exported because the appointment and ordonnance pages build print HTML of
 * their own (patient name, header fields) and need the same escaping. They
 * each used to carry a private copy.
 */
export function escapeHtml(s: string): string {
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
  const name = escapeHtml(printableMedName(med.name, { form: med.type, edited: med.custom }) || "Médicament")
  const posology = escapeHtml(formatPosology(med))
  return `<div style="margin-bottom:16px;"><div style="font-weight:bold;margin-bottom:1px;">${index + 1} - ${name} :</div><div style="padding-left:30px;line-height:1.9;">${posology}</div></div>`
}

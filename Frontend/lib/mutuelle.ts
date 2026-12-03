/**
 * Single source of truth for the mutuelle (health-insurance) field on a patient.
 *
 * There are three patient forms in the app — the list page, the patient-details
 * "Modifier" modal and the header's quick-add — and they used to each carry
 * their own option list and their own "no mutuelle" sentinel. They drifted:
 * the details modal offered 4 options where the others offered 6, and the three
 * sentinels ("none", "NONE", "Aucun") were written into the database as if they
 * were insurer names. The live data still shows it: 1409 patients stored as
 * 'Aucun', 9 as 'NONE', 3 as 'Autre'.
 *
 * Everything about the field lives here so the three forms cannot diverge again.
 */

/** The sentinel the <Select> uses for "no mutuelle". Never stored. */
export const MUTUELLE_NONE = "__none__"

/** The sentinel for "an insurer not in the main list". Never stored on its own. */
export const MUTUELLE_OTHER = "AUTRE"

/** The main schemes, in the order the doctor expects to see them. */
export const MUTUELLE_OPTIONS = [
  { value: "CNSS", label: "CNSS" },
  { value: "CNOPS", label: "CNOPS" },
  { value: "FAR", label: "FAR" },
  { value: "ONE", label: "ONE" },
] as const

/** Private insurers, offered once AUTRE is picked. */
export const MUTUELLE_OTHER_OPTIONS = [
  { value: "AXA", label: "AXA" },
  { value: "RMA", label: "RMA" },
  { value: "CHIM", label: "CHIM" },
  { value: "MASS", label: "MASS" },
  { value: "BP", label: "BP" },
  { value: "WAFA", label: "WAFA" },
  { value: "SAHAM", label: "SAHAM" },
  { value: "ATAL", label: "ATAL" },
  { value: "MGB", label: "MGB" },
] as const

/**
 * Values that mean "no mutuelle" but got stored as text by the old forms.
 * Compared case-insensitively. 'AUTRE'/'Autre' is deliberately NOT here: it
 * means "some other insurer, name not recorded", which is not the same as none
 * — treating it as none would silently drop 109 patients' insurance.
 */
const STORED_NONE_VALUES = new Set(["", "none", "aucun", "aucune", "null", "-"])

const KNOWN_MAIN = new Set<string>(MUTUELLE_OPTIONS.map((o) => o.value))
const KNOWN_OTHER = new Set<string>(MUTUELLE_OTHER_OPTIONS.map((o) => o.value))

/** True when a stored mutuelle value means the patient has no insurance. */
export function isNoMutuelle(stored: string | null | undefined): boolean {
  return STORED_NONE_VALUES.has((stored ?? "").trim().toLowerCase())
}

/**
 * What to show the user for a stored value. Returns "" when there is no
 * mutuelle, so callers can keep using `display && <Badge/>` to hide the badge
 * — which is what made 1409 patients wrongly show a blue "Aucun" badge.
 */
export function mutuelleDisplay(stored: string | null | undefined): string {
  const v = (stored ?? "").trim()
  if (isNoMutuelle(v)) return ""
  const upper = v.toUpperCase()
  // Legacy rows hold the bare sentinel with the insurer name lost.
  if (upper === MUTUELLE_OTHER) return "Autre"
  // Show a known scheme the way the form spells it, so a row saved as "cnss"
  // does not read differently from every other CNSS patient.
  if (KNOWN_MAIN.has(upper) || KNOWN_OTHER.has(upper)) return upper
  return v
}

/**
 * Turn a stored value into the two <Select> values a form needs.
 *
 * This is what makes editing round-trip. Before, a patient stored as "AXA"
 * opened the modal with an *empty* mutuelle box, because "AXA" was not one of
 * the top-level options — the doctor saw a blank field and could not tell
 * whether the patient was insured.
 */
export function mutuelleToForm(stored: string | null | undefined): {
  mutuelle: string
  autre_mutuelle: string
} {
  const v = (stored ?? "").trim()
  if (isNoMutuelle(v)) return { mutuelle: MUTUELLE_NONE, autre_mutuelle: "" }

  const upper = v.toUpperCase()
  if (KNOWN_MAIN.has(upper)) return { mutuelle: upper, autre_mutuelle: "" }
  if (KNOWN_OTHER.has(upper)) return { mutuelle: MUTUELLE_OTHER, autre_mutuelle: upper }

  // Either the bare "AUTRE" sentinel, or an insurer typed in by hand before
  // the list existed. Both belong under AUTRE; the second keeps its own name
  // visible in the free-text box rather than being thrown away.
  if (upper === MUTUELLE_OTHER) return { mutuelle: MUTUELLE_OTHER, autre_mutuelle: "" }
  return { mutuelle: MUTUELLE_OTHER, autre_mutuelle: v }
}

/**
 * The value to send to the API. Empty string means "clear it".
 *
 * Returning "" rather than the sentinel is the whole point: it is what stops
 * another "Aucun" row being created.
 */
export function mutuelleToStored(mutuelle: string, autreMutuelle: string): string {
  const m = (mutuelle ?? "").trim()
  if (!m || m === MUTUELLE_NONE || isNoMutuelle(m)) return ""
  if (m.toUpperCase() === MUTUELLE_OTHER) {
    const named = (autreMutuelle ?? "").trim()
    // Fall back to the bare "AUTRE" marker rather than "" when no insurer is
    // named. Returning "" here looked tidier but silently erased the insurance
    // of the 109 patients already stored as 'AUTRE' the moment anyone saved
    // the edit form after changing something unrelated, like a phone number.
    // "AUTRE" means "insured, insurer not recorded" — vague, but true.
    return named || MUTUELLE_OTHER
  }
  return m
}

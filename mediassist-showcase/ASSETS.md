# Assets, layer manifest & licensing

## 1. Honest statement about the reference images

The brief supplied flattened reference images (`01_vue_ensemble_ligne_claire.png`,
`04_focus_accueil_nurse.png`, `05_focus_espace_medecin.png`,
`06_storyboard_quatre_etapes.png`). Two of the listed files —
`02_brief_visuel_et_parcours.png` and `03_alternative_semi_realiste.png` — were
**not present** in the folder.

Those images were used **as art direction only** (layout, palette, drawing
style, camera framing, journey order). They are **not shipped** in this project
and are **not** used as scene assets, because:

1. They are flattened rasters with **no transparent layers**. Cropping regions
   out of them would produce halos and background rectangles, and would *not*
   produce real parallax.
2. They have the **product UI baked into the pixels** (navbar, headline,
   floating cards, bottom navigation). Reusing them as a background would mean
   either duplicated UI or UI that drifts away from the artwork on zoom.

**The clinic is therefore drawn from scratch as vector SVG**, which is also what
the brief asks for ("recreate/prepare proper separate illustrated layers where
practical", "SVG for crisp line art").

## 2. What "parallax" means here — and what it does not

The layers below are **genuinely independent SVG groups**, each with its own
transform, written every frame by `ClinicStage`. Background layers travel less
than the camera and foreground layers travel more (`parallaxOffset()` in
`lib/stage.ts`), so the depth separation is real and verifiable — not a single
image being panned.

Characters and furniture live on the same base plane (`depth: 1`), exactly as
they would in a hand-built 2.5D scene. There is **no per-limb character
animation** and no independently animated nurse/doctor rig; their idle posture
is static by design. That is stated plainly rather than described as animation.

## 3. Layer manifest

Virtual stage: **2400 × 1200** scene units. Floor line `y = 812`, ceiling
`y = 118`. All layers share this coordinate space and the same origin, so
registration is exact.

| z | Layer | Component | Depth | Notes |
|---|-------|-----------|-------|-------|
| 0 | `view` | *(reserved)* | 0.68 | Slot for content seen through glazing |
| 1 | `room_background` | `scene/Backdrop.tsx` | 0.84 | Ceiling, walls, floor, windows, city + foliage view. Drawn with **900 u horizontal / 900 u vertical bleed** so zooming out never reveals an edge |
| 2 | `architectural_midground` | `scene/Midground.tsx` | 0.93 | Timber slat screen, glazed corridor + door, exam area beyond, certificates, anatomy plate, shelves, hanging plants, signage |
| 3 | `furniture + characters` | `scene/Reception.tsx`, `scene/DoctorOffice.tsx` | 1.00 | Reception desk & nurse; doctor's desk, physician, visitor chairs, credenza, couch, props |
| 4 | `light` | `scene/Foreground.tsx` → `LightOverlay` | 0.78 | Sun shafts + corner shading, `pointer-events: none` |
| 5 | `foreground_plants` | `scene/Foreground.tsx` | 1.14 | Edge leaf clusters — the clearest parallax read |
| 6 | `screens` (DOM) | `screens/DoctorScreen.tsx`, `screens/ReceptionScreen.tsx` | 1.00 | **Real DOM, not raster** |
| 7 | `hotspots` (DOM) | `Hotspot2D.tsx` | 1.00 | Anchored in scene units, counter-scaled so labels stay legible |

### Anchors

| Element | Scene rect | Derivation |
|---|---|---|
| Doctor monitor screen | `x 1604, y 532, 240 × 152` | Inner recess of `Monitor(1724, 608, 256, 168)`, inset 8 |
| Reception monitor screen | `x 492, y 445, 166 × 110` | Inner recess of `Monitor(575, 500, 182, 126)`, inset 8 |

Both are defined once in `lib/stage.ts` (`DOCTOR_SCREEN`, `RECEPTION_SCREEN`)
and consumed by the SVG shell, the DOM screen and the camera target, so the
three can never disagree.

## 4. Licensing

| Asset | Source | Licence |
|---|---|---|
| Clinic illustration (all layers) | **Original work**, authored as SVG in this repository | Project-owned |
| Fonts: Manrope, Inter | Google Fonts, via `next/font` | SIL Open Font License 1.1 |
| Icons | `lucide-react` | ISC |
| Product screenshots `public/captures/*.webp` | Real MediAssist app, **demo dataset** | Project-owned · fictional patients, no real data |

No third-party illustration, stock art, or AI-generated raster is shipped.

## 5. Demo data

Every name, date and value shown on the screens and in the feature panels is
fictional (`BENNANI Z.`, `EL AMRANI N.`, `BENALI Yasmine`, `AB123456`, …). The
OCR panel is explicitly labelled *« Données d'exemple — vérification humaine
requise »*. No real identity document or patient record is reproduced.

"""Tesseract-based OCR fallback engine for CIN extraction.

This is the FALLBACK engine — ``ocr_client.py`` uses it automatically when the
primary engine (a local Ollama vision model, see ``ollama_ocr.py``) can't be
reached, and it can also be selected directly via ``OCR_ENGINE=tesseract``.

No external API, no API key, no quota — everything runs in-process via
Tesseract (``pytesseract``, French-only). Moroccan CIN cards print most
fields in both Arabic and Latin (French) script; the OCR model only knows
Latin/French, so Arabic regions are ignored (usually read as low-confidence
noise and dropped) rather than transcribed.

Real cards (the current biometric format) do NOT print "Nom:"/"Prenom:"
labels next to the name — the surname and given name are just two bare
lines directly above the "Nee le <date>" line. So name extraction is
positional: find the birth-date line, then take the one or two name-shaped
lines immediately before it. A literal-label match (older/alternate layouts
that do print "Nom"/"Prenom") is tried first since it's more precise when
present.

This is inherently less accurate than the vision-model engine: it depends on
layout assumptions and OCR line order surviving intact. Fields that can't be
found are returned as "" rather than failing the whole request. The request
only fails if neither a CIN number nor a name could be found at all. It also
does not crop a face — ``face_crop.py`` (Haar cascade) covers that for both
engines.
"""
import logging
import re
from datetime import datetime

import cv2
import numpy as np
import pytesseract
from PIL import Image

from .exceptions import ExtractionError, OCRError
from .gender_from_name import gender_from_name

logger = logging.getLogger(__name__)

REQUIRED_FIELDS = (
    "first_name",
    "last_name",
    "full_name",
    "cin_number",
    "date_of_birth",
    "place_of_birth",
    "expiry_date",
    "gender",
)

_TESSERACT_LANG = "fra"
_TESSERACT_CONFIG = "--oem 3 --psm 6"

_CIN_NUMBER_RE = re.compile(r"\b[A-Z]{1,2}\d{5,8}\b")
_CIN_LINE_HINT_RE = re.compile(r"n\s*[°ºo]", re.IGNORECASE)
# Separator is usually "." or "/", but OCR sometimes drops a thin "/" and
# leaves just a space (e.g. "05/12 1983") — accept a literal space too, but
# not \s in general, since that would let a match cross a line break.
_DATE_RE = re.compile(r"\b(\d{1,2})[.\/\- ](\d{1,2})[.\/\- ](\d{4})\b")
_PRENOM_LABEL_RE = re.compile(r"pr[ée]nom\s*[:\-]?\s*(.*)", re.IGNORECASE)
_NOM_LABEL_RE = re.compile(r"^nom\s*[:\-]?\s*(.*)", re.IGNORECASE)
# "Ne le" / "Nee le" / "Né(e) le" — tolerate a few stray chars from OCR noise
# between the "ne(e)" stem and "le" (accents, a stray "(e)", etc). This is
# only a first attempt: the label itself is short and accented, so OCR
# mangles it often (seen in practice: "Née le" -> "Vée de"). When it fails
# to match anything, _parse_fields falls back to the first date-shaped line
# instead, since digits survive OCR far more reliably than accented words.
_BIRTH_LABEL_RE = re.compile(r"n[eé]{1,2}.{0,5}\ble\b", re.IGNORECASE)
_EXPIRY_LINE_HINT_RE = re.compile(r"valabl|jusqu", re.IGNORECASE)
# Beaucoup de CIN marocaines n'impriment que l'ANNÉE de naissance
# ("Né le 1953"), pas une date complète. Sans ce motif, la ligne de
# naissance ne contient aucune date reconnaissable : l'ancre glissait sur
# la ligne « Valable jusqu'au ... », ce qui faisait passer la date
# d'expiration pour la date de naissance et décalait tout le reste.
# Nombre de lignes examinees au-dessus de la ligne de naissance pour y
# trouver nom et prenom. Quatre suffit sur les deux generations de cartes
# testees et tient l'en-tete a distance.
_NAME_WINDOW = 4

_YEAR_RE = re.compile(r"\b(19\d{2}|20\d{2})\b")
_PLACE_RE = re.compile(r"\bà\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' \-]{1,40})", re.IGNORECASE)

# Fixed boilerplate that can otherwise look like a "name line" positionally.
_HEADER_WORDS = {
    "ROYAUME", "MAROC", "CARTE", "NATIONALE", "IDENTITE", "IDENTITÉ",
    "SPECIMEN", "VALABLE", "DIRECTEUR", "GENERAL", "GÉNÉRAL", "NATIONAL",
    "SURETE", "SÛRETÉ",
}

# Anything that isn't a letter, space, hyphen or apostrophe — OCR noise on a
# name line (stray digits, colons, pipes from a misread field border).
_NAME_NOISE_RE = re.compile(r"[^A-Za-zÀ-ÿ' \-]")


def _to_gray(image_bytes: bytes) -> np.ndarray:
    array = np.frombuffer(image_bytes, dtype=np.uint8)
    image = cv2.imdecode(array, cv2.IMREAD_COLOR)
    if image is None:
        raise OCRError("The uploaded file could not be decoded as an image.")
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)


def _upscale(gray: np.ndarray, target: int) -> np.ndarray:
    """Agrandit si l'image est plus petite que `target` sur son grand côté."""
    longest = max(gray.shape[:2])
    if longest >= target:
        return gray
    scale = target / longest
    return cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)


def _variants(gray: np.ndarray):
    """Plusieurs préparations de la même image, de la meilleure à la pire.

    Mesuré sur deux cartes réelles, une neuve et une usée, en comptant les
    champs attendus retrouvés dans le texte brut :

        niveaux de gris 2400 px, psm 11  ->  5/5 et 5/5
        Otsu 1600 px, psm 6 (l'ancien)   ->  5/5 et 2/5
        seuil adaptatif 2400 px, psm 4   ->  2/5 et 4/5
        CLAHE                            ->  0/5, inutilisable ici

    La binarisation Otsu, seule préparation utilisée jusqu'ici, écrase les
    caractères d'une carte délavée : sur la carte usée elle faisait lire
    « A284811 » au lieu de « A204911 », et perdait les deux noms. Les
    niveaux de gris simplement agrandis les retrouvent tous. Otsu est
    conservé en second rang : il reste bon sur une carte nette et sert de
    filet si l'image a un fond très bruité.
    """
    big = _upscale(gray, 2400)
    yield "gris-2400/psm11", Image.fromarray(big), "11"
    yield "gris-2400/psm6", Image.fromarray(big), "6"

    legacy = cv2.GaussianBlur(_upscale(gray, 1600), (3, 3), 0)
    legacy = cv2.threshold(legacy, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
    yield "otsu-1600/psm6", Image.fromarray(legacy), "6"

    adaptive = cv2.adaptiveThreshold(
        _upscale(cv2.GaussianBlur(gray, (3, 3), 0), 2400), 255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 11,
    )
    yield "adaptatif-2400/psm4", Image.fromarray(adaptive), "4"


# Score maximal atteignable par _score_fields : on arrête d'essayer des
# variantes dès qu'une préparation l'atteint, inutile de payer les autres.
_PERFECT_SCORE = 7


def _score_fields(data: dict) -> int:
    """Qualité d'une extraction, sans connaître la bonne réponse.

    Sert uniquement à départager les préparations d'image entre elles.
    Le numéro de CIN pèse double : c'est le champ le plus contraint, donc
    celui dont la validité indique le mieux que l'OCR a vraiment lu la
    carte plutôt que du bruit.
    """
    score = 0
    cin = data.get("cin_number") or ""
    if _CIN_NUMBER_RE.fullmatch(cin):
        score += 2
    if data.get("date_of_birth") or data.get("birth_year"):
        score += 1
    if data.get("expiry_date"):
        score += 1
    if len(data.get("place_of_birth") or "") >= 3:
        score += 1
    names = [data.get("first_name") or "", data.get("last_name") or ""]
    if all(any(len(tok) >= 4 for tok in n.split()) for n in names):
        score += 2
    return score


def _name_tokens(value: str) -> str:
    """Ne garde que les mots en CAPITALES d'au moins deux lettres.

    Sur une CIN, nom, prénom et lieu de naissance sont imprimés en
    capitales, tandis que le bruit de Tesseract autour d'eux est en
    minuscules ou en caractères isolés : la ligne « mé - __ MOHAMMADI »
    devenait « Mé Mohammadi » avec l'ancien nettoyage, et la ligne
    « 3 É 41BNI SIDEL JBEL NADOR » perdait BNI, collé au 41 par un chiffre
    parasite. Découper sur tout ce qui n'est pas une lettre, puis exiger
    des capitales, règle les deux cas d'un coup et supprime en prime les
    lignes entièrement parasites (translittérations de l'arabe).
    """
    kept = []
    for token in re.split(r"[^A-Za-zÀ-ÿ'\-]+", value):
        token = token.strip("'-")
        if len(token) < 2 or token != token.upper():
            continue
        if token.upper() in _HEADER_WORDS:
            continue
        kept.append(token)
    return " ".join(kept)


def _clean_name(value: str) -> str:
    value = _NAME_NOISE_RE.sub(" ", value).strip()
    value = re.sub(r"\s+", " ", value)
    return value.title() if value.isupper() else value


def _looks_like_name_line(line: str) -> bool:
    cleaned = _name_tokens(line)
    # OCR noise near the anchor line is often a short garbled fragment (seen
    # in practice: a 2-char "pi" from a mangled label/border). Real Moroccan
    # given/family names are essentially never this short, so this also
    # filters noise without meaningfully risking a real name.
    if len(cleaned) < 3:
        return False
    if set(cleaned.upper().split()) & _HEADER_WORDS:
        return False
    return True


def _normalize_date(day: str, month: str, year: str) -> str | None:
    try:
        return datetime(int(year), int(month), int(day)).strftime("%Y-%m-%d")
    except ValueError:
        return None


def _names_by_label(lines: list[str]) -> tuple[str, str]:
    """Older/alternate layouts that literally print "Nom"/"Prenom" labels."""
    first_name = last_name = ""
    for idx, line in enumerate(lines):
        if not first_name:
            match = _PRENOM_LABEL_RE.search(line)
            if match:
                candidate = match.group(1) or (lines[idx + 1] if idx + 1 < len(lines) else "")
                first_name = _clean_name(candidate)
                continue
        if not last_name:
            match = _NOM_LABEL_RE.match(line)
            if match:
                candidate = match.group(1) or (lines[idx + 1] if idx + 1 < len(lines) else "")
                last_name = _clean_name(candidate)
    return first_name, last_name


def _names_by_position(lines: list[str], birth_idx: int | None) -> tuple[str, str]:
    """Current biometric layout: bare surname + given-name lines directly
    above the "Nee le <date>" line, no labels at all."""
    if birth_idx is None:
        return "", ""

    # _name_tokens plutôt que _clean_name : la ligne du nom arrive entourée
    # de bruit minuscule et de chiffres parasites (« mé - __ MOHAMMADI »,
    # « 3 M EL OUTMANI »). Ne garder que les mots en capitales isole le nom
    # réellement imprimé sur la carte.
    #
    # Fenêtre limitée aux quelques lignes précédant la naissance : sur une
    # carte usée, l'en-tête lui-même laisse des résidus en capitales
    # (« :YAUME DU MAROC » -> « YAUME DU ») qui passeraient pour des noms
    # s'ils étaient cherchés depuis le haut de la carte.
    window = lines[max(0, birth_idx - _NAME_WINDOW) : birth_idx]
    candidates = [_name_tokens(line) for line in window]
    # Au moins un mot d'au moins quatre lettres : écarte les miettes d'OCR
    # du type « ACC » sans exclure « EL OUTMANI », dont le mot long suffit.
    candidates = [
        c for c in candidates
        if len(c) >= 3 and any(len(tok) >= 4 for tok in c.split())
    ]
    if len(candidates) >= 2:
        return candidates[-1].title(), candidates[-2].title()
    if len(candidates) == 1:
        return candidates[-1].title(), ""
    return "", ""


def _strip_n_label_artifact(candidate: str) -> str:
    """Drop a leading "N" that's the "N°" (numéro) label glued onto the code
    by a missing space in OCR (e.g. "NU1234567" -> "U1234567"). Only applies to the
    2-letter-prefix case, since a real 2-letter province prefix starting with "N" would
    otherwise be indistinguishable from this artifact."""
    if len(candidate) > 1 and candidate[0] == "N" and candidate[1].isalpha():
        return candidate[1:]
    return candidate


def _extract_cin_number(raw_text: str, lines: list[str]) -> str:
    for line in lines:
        if _CIN_LINE_HINT_RE.search(line):
            match = _CIN_NUMBER_RE.search(line.upper())
            if match:
                return _strip_n_label_artifact(match.group(0))

    candidates = _CIN_NUMBER_RE.findall(raw_text.upper())
    return _strip_n_label_artifact(candidates[0]) if candidates else ""


def _extract_place_of_birth(lines: list[str], birth_idx: int | None) -> str:
    # Search a small window right after the birth line, not the whole card:
    # a global search can latch onto an unrelated "à" earlier in the noise
    # (header boilerplate, Arabic-as-Latin garbage, ...).
    window = lines[birth_idx : birth_idx + 3] if birth_idx is not None else lines
    match = _PLACE_RE.search("\n".join(window))
    if match:
        # Même filtre capitales que pour les noms : cette branche laissait
        # sinon passer les résidus minuscules de fin de ligne, d'où un
        # « Bni Sidel Bel Nador Cr » sur la carte usée.
        tokens = _name_tokens(match.group(1))
        if len(tokens) >= 3:
            return tokens.title()
        return _clean_name(match.group(1))

    # Repli : le « à » qui précède le lieu est souvent illisible, ou collé à
    # du bruit chiffré (« 41BNI SIDEL JBEL NADOR »). Les mots en capitales
    # de la ligne suivante donnent le lieu sans dépendre de ce caractère.
    if birth_idx is not None and birth_idx + 1 < len(lines):
        candidate = _name_tokens(lines[birth_idx + 1])
        if len(candidate) >= 3:
            return candidate.title()

    return ""


def _date_candidates(lines: list[str]) -> list[dict]:
    """Toutes les dates et annees lisibles, avec leur ligne d'origine.

    Une annee seule recoit la cle de tri "YYYY-00-00" : elle se classe
    avant toute date reelle de la meme annee, ce qui suffit pour un
    classement chronologique.
    """
    found = []
    for idx, line in enumerate(lines):
        matches = list(_DATE_RE.finditer(line))
        for m in matches:
            iso = _normalize_date(*m.groups())
            if iso:
                found.append({"idx": idx, "key": iso, "iso": iso, "year": iso[:4]})
        if not matches:
            ym = _YEAR_RE.search(line)
            if ym:
                year = ym.group(1)
                found.append({"idx": idx, "key": year + "-00-00", "iso": "", "year": year})
    return found


def _resolve_dates(lines: list[str]) -> tuple[int | None, str, str, str]:
    """Separe naissance et expiration, et renvoie l'ancre de la naissance.

    Les libelles sont peu fiables : sur une carte usee, Tesseract rend
    "Valable jusqu'au" en "varabie :uaqu'au" et "Ne le" en "Ne'e", si bien
    qu'aucune detection par mot-cle ne tient. L'invariant exploite ici est
    semantique et ne depend d'aucun caractere : UNE CARTE NE PEUT PAS
    EXPIRER AVANT LA NAISSANCE DE SON TITULAIRE. La date la plus ancienne
    est donc la naissance, la plus recente l'expiration.

    Les libelles restent utilises quand ils sont lisibles, parce qu'ils
    sont plus precis : ils tranchent le cas d'une carte ou une seule date
    a pu etre lue, que l'ordre chronologique laisserait ambigu.

    Renvoie (indice de la ligne de naissance, date_of_birth, birth_year,
    expiry_date). date_of_birth reste vide quand la carte ne porte que
    l'annee : on ne fabrique pas un 1er janvier, ce serait une donnee
    fausse dans un dossier medical.
    """
    found = _date_candidates(lines)
    if not found:
        return None, "", "", ""

    labelled_birth = next(
        (c for c in found if _BIRTH_LABEL_RE.search(lines[c["idx"]])), None
    )
    labelled_expiry = next(
        (c for c in found if _EXPIRY_LINE_HINT_RE.search(lines[c["idx"]])), None
    )

    ordered = sorted(found, key=lambda c: c["key"])
    birth = labelled_birth or ordered[0]
    expiry = labelled_expiry
    if expiry is None or expiry is birth:
        later = [c for c in ordered if c["key"] > birth["key"]]
        expiry = later[-1] if later else None

    # Une expiration sans annee complete n'a pas de sens a afficher.
    expiry_date = expiry["iso"] if expiry and expiry is not birth else ""

    return birth["idx"], birth["iso"], ("" if birth["iso"] else birth["year"]), expiry_date


def _parse_fields(raw_text: str) -> dict:
    lines = [line.strip() for line in raw_text.splitlines() if line.strip()]

    birth_idx, date_of_birth, birth_year, expiry_date = _resolve_dates(lines)

    first_name, last_name = _names_by_label(lines)
    if not first_name and not last_name:
        first_name, last_name = _names_by_position(lines, birth_idx)

    cin_number = _extract_cin_number(raw_text, lines)
    place_of_birth = _extract_place_of_birth(lines, birth_idx)

    full_name = f"{first_name} {last_name}".strip()

    return {
        "first_name": first_name,
        "last_name": last_name,
        "full_name": full_name,
        "cin_number": cin_number,
        "date_of_birth": date_of_birth,
        # Rempli uniquement quand la carte ne porte que l'année : la saisie
        # reste à compléter par le praticien, on n'invente pas un jour.
        "birth_year": birth_year,
        "place_of_birth": place_of_birth,
        "expiry_date": expiry_date,
        # No vision model here to read gender — infer from the name (best-effort).
        "gender": gender_from_name(first_name),
    }


def extract_cin_tesseract(image_bytes: bytes) -> dict:
    """Extract structured CIN fields from a card image using local Tesseract OCR.

    Args:
        image_bytes: Raw bytes of the uploaded CIN image (JPEG/PNG).

    Returns:
        A dict with exactly the keys in ``REQUIRED_FIELDS``. Fields that
        couldn't be read are returned as "".

    Raises:
        OCRError: If the image can't be decoded or Tesseract itself fails.
        ExtractionError: If neither a CIN number nor a name could be found.
    """
    gray = _to_gray(image_bytes)

    best: dict | None = None
    best_score = -1
    best_label = ""

    for label, image, psm in _variants(gray):
        try:
            raw_text = pytesseract.image_to_string(
                image, lang=_TESSERACT_LANG, config=f"--oem 3 --psm {psm}"
            )
        except pytesseract.TesseractNotFoundError as exc:
            raise OCRError(f"Tesseract is not installed or not on PATH: {exc}") from exc
        except Exception as exc:  # noqa: BLE001 - surface any OCR failure as 502
            logger.exception("Tesseract OCR call failed (%s)", label)
            raise OCRError(f"OCR request failed: {exc}") from exc

        candidate = _parse_fields(raw_text)
        score = _score_fields(candidate)
        logger.info("OCR %s -> score %d/%d", label, score, _PERFECT_SCORE)

        if score > best_score:
            best, best_score, best_label = candidate, score, label
        if score >= _PERFECT_SCORE:
            break

    data = best or {field: "" for field in REQUIRED_FIELDS}
    logger.info("OCR retenu : %s (score %d/%d)", best_label, best_score, _PERFECT_SCORE)

    if not data["cin_number"] and not data["first_name"] and not data["last_name"]:
        raise ExtractionError(
            "Could not find a CIN number or name in this image. "
            "Try a clearer, well-lit, non-blurry photo of the card."
        )

    return data

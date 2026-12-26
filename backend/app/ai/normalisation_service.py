"""3. Medicine Normalisation Service: canonicalises salts, strengths, forms, and release types."""

import re
from typing import List, Tuple

INGREDIENT_ALIASES = {
    "acetaminophen": "paracetamol",
    "amoxycillin": "amoxicillin",
    "clavulanate": "clavulanic acid",
    "metformin hcl": "metformin",
    "metformin hydrochloride": "metformin",
    "atorvastatin calcium": "atorvastatin",
    "pantoprazole sodium": "pantoprazole",
    "azithromycin dihydrate": "azithromycin",
    "salbutamol sulphate": "salbutamol",
    "albuterol": "salbutamol",
}

RELEASE_ALIASES = {
    "sr": "sustained release",
    "sustained release": "sustained release",
    "er": "extended release",
    "xr": "extended release",
    "extended release": "extended release",
    "cr": "controlled release",
    "controlled release": "controlled release",
    "ec": "enteric coated",
    "enteric coated": "enteric coated",
    "ir": "immediate release",
    "immediate release": "immediate release",
}


def normalize_ingredient_name(name: str) -> str:
    cleaned = re.sub(r"\s+", " ", name.strip().lower())
    return INGREDIENT_ALIASES.get(cleaned, cleaned)


def normalize_release_mechanism(release: str | None) -> str:
    if not release:
        return "immediate release"
    cleaned = re.sub(r"\s+", " ", release.strip().lower())
    return RELEASE_ALIASES.get(cleaned, cleaned)


def normalize_dosage_form(form: str | None) -> str:
    if not form:
        return "tablet"
    return form.strip().lower()


def parse_strength_tokens(strength_text: str | None) -> List[Tuple[float, str]]:
    """Parse strength text like '500 mg + 125 mg' into sorted numeric/unit tuples."""
    if not strength_text:
        return []
    matches = re.findall(r"(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml|iu)", strength_text.lower())
    result: List[Tuple[float, str]] = []
    for val_str, unit in matches:
        val = float(val_str)
        # Convert g -> mg for canonical comparison when applicable
        if unit == "g":
            val = val * 1000.0
            unit = "mg"
        result.append((round(val, 4), unit))
    return result


def build_formulation_signature(
    ingredients_with_strengths: List[Tuple[str, float, str]],
    dosage_form: str,
    route: str = "Oral",
    release_mechanism: str = "Immediate Release",
) -> str:
    """Create deterministic canonical signature for exact formulation equivalence."""
    norm_parts = sorted(
        f"{normalize_ingredient_name(name)}:{round(float(val), 4):g}{unit.lower()}"
        for name, val, unit in ingredients_with_strengths
    )
    return "|".join([
        "+".join(norm_parts),
        normalize_dosage_form(dosage_form),
        route.strip().lower(),
        normalize_release_mechanism(release_mechanism),
    ])

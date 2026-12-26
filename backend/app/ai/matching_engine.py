"""4. Formulation Matching Engine.

Matches against verified MedicineCatalogue (and verified brand names) comparing:
- Active ingredients / ingredient combinations (or exact verified brand name)
- Strength of each ingredient
- Dosage form
- Route
- Release mechanism

Never equates medicines based on name similarity alone, never recommends
higher strengths, and never independently suggests substitutions.
"""

from dataclasses import dataclass
import re
from typing import List, Optional, Tuple

from sqlalchemy.orm import Session, joinedload

from app.ai.normalisation_service import (
    normalize_dosage_form,
    normalize_ingredient_name,
    normalize_release_mechanism,
    parse_strength_tokens,
)
from app.models.enums import CatalogueVerificationStatus
from app.models.medicine import MedicineBrand, MedicineCatalogue


@dataclass
class FormulationMatchResult:
    medicine: Optional[MedicineCatalogue]
    confidence: float
    match_type: str  # EXACT_FORMULATION | INGREDIENT_ONLY_MISMATCH | NO_MATCH
    mismatch_reasons: List[str]
    matched_brand_name: Optional[str] = None


def match_medicine_formulation(
    db: Session,
    *,
    ingredient_text: Optional[str],
    strength_text: Optional[str],
    dosage_form: Optional[str],
    release_mechanism: Optional[str],
    route: str = "Oral",
) -> FormulationMatchResult:
    """Match extracted prescription attributes against verified MedicineCatalogue."""
    if not ingredient_text or not ingredient_text.strip():
        return FormulationMatchResult(None, 0.0, "NO_MATCH", ["Medicine name not identified"])

    raw_query = ingredient_text.strip()
    raw_ingredients = [
        normalize_ingredient_name(part)
        for part in raw_query.split("+")
        if part.strip()
    ]
    parsed_strengths = parse_strength_tokens(strength_text)
    target_form = normalize_dosage_form(dosage_form) if dosage_form else None
    target_release = normalize_release_mechanism(release_mechanism) if release_mechanism else "immediate release"
    target_route = route.strip().lower()

    candidates = (
        db.query(MedicineCatalogue)
        .options(joinedload(MedicineCatalogue.ingredients), joinedload(MedicineCatalogue.brands))
        .filter(
            MedicineCatalogue.deleted_at.is_(None),
            MedicineCatalogue.verification_status.in_(
                [CatalogueVerificationStatus.VERIFIED, CatalogueVerificationStatus.PENDING_REVIEW]
            ),
        )
        .all()
    )

    # First check exact brand name match (or brand stem when strength/form/release match cleanly)
    query_low = raw_query.lower()
    for med in candidates:
        med_strength_pairs = sorted(
            (round(float(ing.strength_value), 4), ing.strength_unit.lower())
            for ing in med.ingredients
        )
        for b in med.brands:
            if b.deleted_at is not None:
                continue
            brand_clean = b.brand_name.replace("(Demo)", "").strip().lower()
            brand_stem = re.sub(
                r"(?:\s*[-–]\s*|\s+)(?:\d+(?:\.\d+)?(?:\s*(?:mg|mcg|g|ml|iu))?|\b(?:duo|sr|er|ec|cr|dt)\b)+\s*$",
                "",
                brand_clean,
                flags=re.I,
            ).strip()
            exact_brand = query_low == brand_clean or query_low == b.brand_name.lower()
            stem_brand = bool(brand_stem and query_low == brand_stem and parsed_strengths)
            if exact_brand or stem_brand:
                if parsed_strengths and sorted(parsed_strengths) != med_strength_pairs:
                    continue
                if target_form and normalize_dosage_form(med.dosage_form) != target_form:
                    continue
                if release_mechanism and normalize_release_mechanism(med.release_mechanism) != target_release:
                    continue
                return FormulationMatchResult(med, 0.95, "EXACT_FORMULATION", [], matched_brand_name=b.brand_name)

    best_partial: Optional[Tuple[MedicineCatalogue, List[str]]] = None

    for med in candidates:
        med_ingredients = sorted(
            (normalize_ingredient_name(ing.normalized_name), round(float(ing.strength_value), 4), ing.strength_unit.lower())
            for ing in med.ingredients
        )
        med_ing_names = [m[0] for m in med_ingredients]

        # 1. Exact active ingredient set match (never name-similarity)
        if sorted(raw_ingredients) != sorted(med_ing_names):
            continue

        reasons: List[str] = []

        # 2. Strength of each ingredient must match exactly
        if parsed_strengths:
            if len(parsed_strengths) != len(med_ingredients):
                reasons.append("Ingredient strength count mismatch")
            else:
                target_pairs: List[Tuple[str, float, str]] = sorted(
                    (raw_ingredients[i], parsed_strengths[i][0], parsed_strengths[i][1])
                    for i in range(len(raw_ingredients))
                )
                if target_pairs != med_ingredients:
                    reasons.append(
                        f"Strength mismatch: prescription specifies {strength_text}, catalogue formulation is {med.strength_summary}"
                    )
        else:
            reasons.append("Strength not identified in prescription")

        # 3. Dosage form check (if identified in prescription)
        if target_form and normalize_dosage_form(med.dosage_form) != target_form:
            reasons.append(f"Dosage form mismatch: {target_form} vs {med.dosage_form}")

        # 4. Route check
        if med.route.strip().lower() != target_route:
            reasons.append(f"Route mismatch: {target_route} vs {med.route}")

        # 5. Release mechanism check
        if normalize_release_mechanism(med.release_mechanism) != target_release:
            reasons.append(
                f"Release mechanism mismatch: {target_release} vs {med.release_mechanism}"
            )

        if not reasons:
            return FormulationMatchResult(
                medicine=med,
                confidence=0.96,
                match_type="EXACT_FORMULATION",
                mismatch_reasons=[],
            )
        if best_partial is None:
            best_partial = (med, reasons)

    if best_partial:
        return FormulationMatchResult(
            medicine=None,
            confidence=0.35,
            match_type="INGREDIENT_ONLY_MISMATCH",
            mismatch_reasons=best_partial[1],
        )

    return FormulationMatchResult(None, 0.0, "NO_MATCH", ["No matching verified formulation in catalogue"])

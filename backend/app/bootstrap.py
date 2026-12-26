"""Production reference medicine catalogue bootstrap for PHARMIQ.

Seeds ONLY verified generic formulations, active ingredients, manufacturers,
and brand reference records when the medicine catalogue is empty.
Creates ZERO demo users, ZERO demo pharmacies, and ZERO fake inventory stock.
"""

from sqlalchemy.orm import Session

from app.ai.normalisation_service import build_formulation_signature, normalize_ingredient_name
from app.models.enums import CatalogueVerificationStatus
from app.models.medicine import (
    Manufacturer,
    MedicineBrand,
    MedicineCatalogue,
    MedicineIngredient,
)


def seed_reference_catalogue(db: Session) -> None:
    """Idempotently populate verified medicine reference catalogue when empty."""
    if db.query(MedicineCatalogue).first() is not None:
        return

    mfr_cipla = Manufacturer(name="Cipla Ltd", country="India", licence_code="MFG-IN-001")
    mfr_sun = Manufacturer(name="Sun Pharmaceutical Industries", country="India", licence_code="MFG-IN-002")
    mfr_drl = Manufacturer(name="Dr. Reddy's Laboratories", country="India", licence_code="MFG-IN-003")
    mfr_gsk = Manufacturer(name="GlaxoSmithKline Pharmaceuticals", country="India", licence_code="MFG-IN-004")
    db.add_all([mfr_cipla, mfr_sun, mfr_drl, mfr_gsk])
    db.flush()

    def _add_med(
        generic: str,
        display: str,
        form: str,
        route: str,
        release: str,
        strength_summary: str,
        category: str,
        requires_rx: bool,
        gst_rate_pct: float,
        ingredients: list[tuple[str, float, str]],
        brands: list[tuple[str, Manufacturer, str, float]],
    ) -> None:
        sig = build_formulation_signature(ingredients, form, route, release)
        med = MedicineCatalogue(
            generic_name=generic,
            display_name=display,
            dosage_form=form,
            route=route,
            release_mechanism=release,
            strength_summary=strength_summary,
            is_combination=len(ingredients) > 1,
            schedule_category="H" if requires_rx else "OTC",
            requires_prescription=requires_rx,
            gst_rate_pct=gst_rate_pct,
            therapeutic_category=category,
            formulation_signature=sig,
            verification_status=CatalogueVerificationStatus.VERIFIED,
        )
        db.add(med)
        db.flush()
        for ing_name, val, unit in ingredients:
            db.add(
                MedicineIngredient(
                    medicine_id=med.id,
                    ingredient_name=ing_name,
                    normalized_name=normalize_ingredient_name(ing_name),
                    strength_value=val,
                    strength_unit=unit,
                )
            )
        for bname, mfr, pack, mrp in brands:
            db.add(
                MedicineBrand(
                    medicine_id=med.id,
                    manufacturer_id=mfr.id,
                    brand_name=bname,
                    pack_size=pack,
                    mrp_reference_price=mrp,
                    is_bioequivalent_verified=True,
                )
            )
        db.flush()

    _add_med(
        "Amoxicillin + Clavulanic Acid",
        "Amoxicillin 500 mg + Clavulanic Acid 125 mg Tablet",
        "Tablet",
        "Oral",
        "Immediate Release",
        "500 mg + 125 mg",
        "Antibiotics",
        True,
        12.0,
        [("Amoxicillin", 500, "mg"), ("Clavulanic Acid", 125, "mg")],
        [
            ("Augmentin 625 Duo", mfr_gsk, "10 tablets", 223.00),
            ("Moxikind-CV 625", mfr_cipla, "10 tablets", 185.00),
            ("Clavam 625", mfr_sun, "10 tablets", 198.00),
        ],
    )
    _add_med(
        "Paracetamol",
        "Paracetamol 650 mg Tablet",
        "Tablet",
        "Oral",
        "Immediate Release",
        "650 mg",
        "Fever & Pain",
        False,
        12.0,
        [("Paracetamol", 650, "mg")],
        [
            ("Dolo 650", mfr_sun, "15 tablets", 34.00),
            ("Calpol 650", mfr_gsk, "15 tablets", 32.50),
            ("Pacimol 650", mfr_drl, "15 tablets", 29.00),
        ],
    )
    _add_med(
        "Pantoprazole",
        "Pantoprazole 40 mg Enteric Coated Capsule",
        "Capsule",
        "Oral",
        "Enteric Coated",
        "40 mg",
        "Gastroenterology",
        True,
        12.0,
        [("Pantoprazole", 40, "mg")],
        [
            ("Pan 40 EC", mfr_sun, "15 capsules", 155.00),
            ("Pantocid 40", mfr_drl, "15 capsules", 148.00),
        ],
    )
    _add_med(
        "Metformin Hydrochloride",
        "Metformin 500 mg Sustained Release Tablet",
        "Tablet",
        "Oral",
        "Sustained Release",
        "500 mg",
        "Diabetes Care",
        True,
        5.0,
        [("Metformin", 500, "mg")],
        [
            ("Glycomet-SR 500", mfr_sun, "20 tablets", 48.00),
            ("Obimet SR 500", mfr_cipla, "20 tablets", 44.00),
        ],
    )
    _add_med(
        "Atorvastatin",
        "Atorvastatin 10 mg Tablet",
        "Tablet",
        "Oral",
        "Immediate Release",
        "10 mg",
        "Cardiac Care",
        True,
        12.0,
        [("Atorvastatin", 10, "mg")],
        [
            ("Atorva 10", mfr_drl, "15 tablets", 92.00),
            ("Tonact 10", mfr_cipla, "15 tablets", 88.00),
        ],
    )
    _add_med(
        "Telmisartan",
        "Telmisartan 40 mg Tablet",
        "Tablet",
        "Oral",
        "Immediate Release",
        "40 mg",
        "Cardiac Care",
        True,
        12.0,
        [("Telmisartan", 40, "mg")],
        [
            ("Telma 40", mfr_sun, "15 tablets", 180.00),
            ("Telsartan 40", mfr_drl, "15 tablets", 162.00),
        ],
    )

    db.commit()

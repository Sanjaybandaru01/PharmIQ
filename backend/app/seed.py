"""Development-only demo data seeder for PHARMIQ (strictly labelled, zero reservation data)."""

from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.ai.normalisation_service import build_formulation_signature, normalize_ingredient_name
from app.core.security import hash_password
from app.models.enums import (
    AccountStatus,
    CatalogueVerificationStatus,
    NotificationType,
    PharmacyVerificationStatus,
    StockFreshness,
    StockStatus,
    UserRole,
)
from app.models.medicine import (
    InventoryBatch,
    InventoryItem,
    Manufacturer,
    MedicineBrand,
    MedicineCatalogue,
    MedicineIngredient,
)
from app.models.operations import AuditLog, Notification
from app.models.pharmacy import (
    PharmacyLicence,
    PharmacyLocation,
    PharmacyMembership,
    PharmacyProfile,
)
from app.models.user import PatientProfile, User, UserConsent


def seed_demo_data(db: Session) -> None:
    """Idempotently seed clearly labelled development records when database is empty."""
    if db.query(User).first() is not None:
        return

    now = datetime.now(timezone.utc)

    patient1 = User(
        full_name="Aarav Sharma (Demo Patient)",
        email="patient@pharmiq.demo",
        mobile_number="+919800000001",
        password_hash=hash_password("Patient@123"),
        role=UserRole.PATIENT,
        status=AccountStatus.ACTIVE,
        is_email_verified=True,
        is_mobile_verified=True,
    )
    patient2 = User(
        full_name="Meera Nair (Demo Patient 2)",
        email="patient2@pharmiq.demo",
        mobile_number="+919800000002",
        password_hash=hash_password("Patient@123"),
        role=UserRole.PATIENT,
        status=AccountStatus.ACTIVE,
        is_email_verified=True,
        is_mobile_verified=True,
    )
    owner1 = User(
        full_name="Dr. Rajesh Kulkarni (Demo Owner)",
        email="owner@pharmiq.demo",
        mobile_number="+919800000011",
        password_hash=hash_password("Owner@123"),
        role=UserRole.PHARMACY_OWNER,
        status=AccountStatus.ACTIVE,
        is_email_verified=True,
        is_mobile_verified=True,
    )
    owner2 = User(
        full_name="Kavitha Reddy (Demo Owner 2)",
        email="owner2@pharmiq.demo",
        mobile_number="+919800000012",
        password_hash=hash_password("Owner@123"),
        role=UserRole.PHARMACY_OWNER,
        status=AccountStatus.ACTIVE,
        is_email_verified=True,
        is_mobile_verified=True,
    )
    owner3 = User(
        full_name="Suresh Iyer (Demo Owner 3)",
        email="owner3@pharmiq.demo",
        mobile_number="+919800000013",
        password_hash=hash_password("Owner@123"),
        role=UserRole.PHARMACY_OWNER,
        status=AccountStatus.ACTIVE,
        is_email_verified=True,
        is_mobile_verified=True,
    )
    pending_owner = User(
        full_name="Neha Verma (Pending Owner)",
        email="pending.owner@pharmiq.demo",
        mobile_number="+919800000014",
        password_hash=hash_password("Owner@123"),
        role=UserRole.PHARMACY_OWNER,
        status=AccountStatus.ACTIVE,
        is_email_verified=True,
        is_mobile_verified=True,
    )
    admin = User(
        full_name="Siddharth Rao (Demo Admin)",
        email="admin@pharmiq.demo",
        mobile_number="+919800000099",
        password_hash=hash_password("Admin@123"),
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        is_email_verified=True,
        is_mobile_verified=True,
    )

    db.add_all([patient1, patient2, owner1, owner2, owner3, pending_owner, admin])
    db.flush()

    for u in (patient1, patient2):
        db.add(
            PatientProfile(
                user_id=u.id,
                default_city="Bengaluru",
                saved_addresses=[],
                saved_pharmacy_ids=[],
                recent_searches=[],
            )
        )
        db.add(UserConsent(user_id=u.id, consent_type="TERMS_OF_SERVICE", granted=True))
        db.add(UserConsent(user_id=u.id, consent_type="PRIVACY_POLICY", granted=True))

    mfr_cipla = Manufacturer(name="Cipla Labs", country="India", licence_code="MFG-IN-001")
    mfr_sun = Manufacturer(name="Sun Pharma", country="India", licence_code="MFG-IN-002")
    mfr_drl = Manufacturer(name="Dr. Reddy's", country="India", licence_code="MFG-IN-003")
    mfr_gsk = Manufacturer(name="GSK Pharmaceuticals", country="India", licence_code="MFG-IN-004")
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
    ) -> tuple[MedicineCatalogue, list[MedicineBrand]]:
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
        brand_objs = []
        for bname, mfr, pack, mrp in brands:
            b = MedicineBrand(
                medicine_id=med.id,
                manufacturer_id=mfr.id,
                brand_name=bname,
                pack_size=pack,
                mrp_reference_price=mrp,
                is_bioequivalent_verified=True,
            )
            db.add(b)
            brand_objs.append(b)
        db.flush()
        return med, brand_objs

    _, brands_amox = _add_med(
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
    _, brands_pcm = _add_med(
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
    _, brands_panto = _add_med(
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
    _, brands_metformin = _add_med(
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
    _, brands_atorva = _add_med(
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
    _, brands_telmi = _add_med(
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

    def _create_pharmacy(
        owner: User,
        name: str,
        addr: str,
        city: str,
        pin: str,
        lat: float,
        lng: float,
        lic_no: str,
        ver_status: PharmacyVerificationStatus,
        freshness: StockFreshness,
        sync_hours_ago: int,
    ) -> PharmacyProfile:
        ph = PharmacyProfile(
            name=name,
            owner_name=owner.full_name,
            contact_number=owner.mobile_number,
            email=owner.email,
            description=f"Development seed pharmacy in {city}.",
            operating_hours={"mon_sat": "08:00 - 22:30", "sun": "09:00 - 21:00"},
            hours_verified=(ver_status == PharmacyVerificationStatus.APPROVED),
            verification_status=ver_status,
            verified_by_admin_id=admin.id if ver_status == PharmacyVerificationStatus.APPROVED else None,
            verified_at=now if ver_status == PharmacyVerificationStatus.APPROVED else None,
            stock_freshness_mode=freshness,
            last_inventory_sync_at=now - timedelta(hours=sync_hours_ago),
        )
        db.add(ph)
        db.flush()
        db.add(
            PharmacyLocation(
                pharmacy_id=ph.id,
                address_line_1=addr,
                city=city,
                state="Karnataka",
                postal_code=pin,
                latitude=lat,
                longitude=lng,
            )
        )
        db.add(
            PharmacyLicence(
                pharmacy_id=ph.id,
                licence_number=lic_no,
                licence_type="RETAIL_DRUG_LICENCE_20_21",
                issuing_authority="Karnataka Drugs Control Department",
                verification_status=ver_status,
                reviewed_by_admin_id=admin.id if ver_status == PharmacyVerificationStatus.APPROVED else None,
                reviewed_at=now if ver_status == PharmacyVerificationStatus.APPROVED else None,
            )
        )
        db.add(PharmacyMembership(user_id=owner.id, pharmacy_id=ph.id, membership_role="OWNER", is_primary=True))
        return ph

    ph1 = _create_pharmacy(
        owner1,
        "Indiranagar MedCare Pharmacy (Dev)",
        "42, 100 Feet Road, Indiranagar",
        "Bengaluru",
        "560038",
        12.9784,
        77.6408,
        "KA-BLR-DEV-2026-001",
        PharmacyVerificationStatus.APPROVED,
        StockFreshness.POS_SYNCHRONISED,
        1,
    )
    ph2 = _create_pharmacy(
        owner2,
        "Koramangala Wellness Chemists (Dev)",
        "18, 80 Feet Road, 4th Block, Koramangala",
        "Bengaluru",
        "560034",
        12.9352,
        77.6245,
        "KA-BLR-DEV-2026-002",
        PharmacyVerificationStatus.APPROVED,
        StockFreshness.OWNER_CONFIRMED,
        4,
    )
    ph3 = _create_pharmacy(
        owner3,
        "MG Road JanAushadhi & Care (Dev)",
        "112, Church Street Cross, MG Road",
        "Bengaluru",
        "560001",
        12.9752,
        77.6045,
        "KA-BLR-DEV-2026-003",
        PharmacyVerificationStatus.APPROVED,
        StockFreshness.OWNER_CONFIRMED,
        60,
    )
    _create_pharmacy(
        pending_owner,
        "Whitefield HealthPlus Pharmacy (Pending)",
        "77, ITPL Main Road, Whitefield",
        "Bengaluru",
        "560066",
        12.9698,
        77.7499,
        "KA-BLR-DEV-2026-099",
        PharmacyVerificationStatus.PENDING,
        StockFreshness.OWNER_CONFIRMED,
        2,
    )

    def _stock(ph: PharmacyProfile, brand: MedicineBrand, qty: int, price: float, batch_no: str, exp_days: int, hours_ago: int = 2) -> InventoryItem:
        status = StockStatus.IN_STOCK if qty > 10 else (StockStatus.LOW_STOCK if qty > 0 else StockStatus.OUT_OF_STOCK)
        inv = InventoryItem(
            pharmacy_id=ph.id,
            brand_id=brand.id,
            available_quantity=qty,
            low_stock_threshold=10,
            selling_price=price,
            stock_status=status,
            stock_freshness=ph.stock_freshness_mode,
            last_confirmed_at=now - timedelta(hours=hours_ago),
        )
        db.add(inv)
        db.flush()
        db.add(
            InventoryBatch(
                inventory_item_id=inv.id,
                batch_number=batch_no,
                expiry_date=date.today() + timedelta(days=exp_days),
                quantity=qty,
            )
        )
        return inv

    _stock(ph1, brands_amox[1], 45, 168.00, "MK26-A1", 320, 1)
    _stock(ph1, brands_amox[0], 20, 210.00, "AG26-B2", 290, 1)
    _stock(ph1, brands_pcm[0], 80, 29.50, "DL26-C1", 400, 1)
    _stock(ph1, brands_metformin[1], 55, 39.00, "OB26-D1", 365, 1)
    _stock(ph1, brands_atorva[1], 8, 79.00, "TN26-E1", 210, 1)

    _stock(ph2, brands_amox[2], 30, 182.00, "CL26-F1", 310, 4)
    _stock(ph2, brands_pcm[1], 60, 28.00, "CP26-G2", 380, 4)
    _stock(ph2, brands_panto[0], 35, 134.00, "PN26-H1", 280, 4)
    _stock(ph2, brands_telmi[1], 40, 145.00, "TS26-J1", 340, 4)
    _stock(ph2, brands_atorva[0], 25, 84.00, "AT26-K1", 300, 4)

    _stock(ph3, brands_pcm[2], 120, 22.00, "PC26-L1", 420, 60)
    _stock(ph3, brands_panto[1], 50, 118.00, "PT26-M1", 350, 60)
    _stock(ph3, brands_metformin[0], 45, 36.00, "GL26-N1", 360, 60)
    _stock(ph3, brands_telmi[0], 0, 152.00, "TL26-P1", 240, 60)

    db.add(
        Notification(
            user_id=owner1.id,
            notification_type=NotificationType.LOW_INVENTORY,
            title="Low stock alert: Tonact 10",
            message="Available stock is 8 units (below threshold of 10).",
        )
    )
    db.add(
        AuditLog(
            actor_user_id=admin.id,
            actor_role=UserRole.ADMIN.value,
            action="DEV_ENVIRONMENT_SEEDED",
            resource_type="System",
            details={"note": "Development seed data initialized without reservations."},
        )
    )
    db.commit()

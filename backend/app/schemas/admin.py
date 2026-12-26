"""Schemas for admin verification, user management, and medicine catalogue."""

from typing import List, Optional

from pydantic import BaseModel, Field

from app.models.enums import AccountStatus, CatalogueVerificationStatus, PharmacyVerificationStatus


class PharmacyVerificationAction(BaseModel):
    status: PharmacyVerificationStatus
    reason: Optional[str] = None
    hours_verified: bool = True


class UserAccountStatusUpdate(BaseModel):
    status: AccountStatus
    is_email_verified: Optional[bool] = None
    is_mobile_verified: Optional[bool] = None
    reason: Optional[str] = None


class IngredientInput(BaseModel):
    ingredient_name: str = Field(min_length=2, max_length=180)
    strength_value: float = Field(gt=0)
    strength_unit: str = Field(min_length=1, max_length=24)
    salt_form: Optional[str] = None


class MedicineCatalogueCreate(BaseModel):
    generic_name: str = Field(min_length=2, max_length=220)
    display_name: str = Field(min_length=2, max_length=240)
    dosage_form: str = Field(min_length=2, max_length=80)
    route: str = "Oral"
    release_mechanism: str = "Immediate Release"
    strength_summary: str = Field(min_length=1, max_length=120)
    schedule_category: str = "H"
    requires_prescription: bool = True
    therapeutic_category: str = "General"
    verification_status: CatalogueVerificationStatus = CatalogueVerificationStatus.VERIFIED
    ingredients: List[IngredientInput]
    initial_brand_name: Optional[str] = None
    manufacturer_name: Optional[str] = None
    pack_size: str = "10 units"
    mrp_reference_price: float = Field(gt=0, default=100.0)


class MedicineCatalogueUpdate(BaseModel):
    generic_name: Optional[str] = Field(default=None, min_length=2, max_length=220)
    display_name: Optional[str] = Field(default=None, min_length=2, max_length=240)
    dosage_form: Optional[str] = Field(default=None, min_length=2, max_length=80)
    route: Optional[str] = Field(default=None, min_length=2, max_length=60)
    release_mechanism: Optional[str] = Field(default=None, min_length=2, max_length=80)
    strength_summary: Optional[str] = Field(default=None, min_length=1, max_length=120)
    schedule_category: Optional[str] = Field(default=None, max_length=20)
    requires_prescription: Optional[bool] = None
    therapeutic_category: Optional[str] = Field(default=None, max_length=80)
    verification_status: Optional[CatalogueVerificationStatus] = None

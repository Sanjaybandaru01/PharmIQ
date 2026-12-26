"""Schemas for prescriptions and patient medicine comparison."""

from typing import List, Optional

from pydantic import BaseModel, Field

from app.models.enums import MedicineReviewStatus


class PrescriptionItemUpdate(BaseModel):
    id: str
    extracted_name: str = Field(min_length=1, max_length=220)
    brand_name: Optional[str] = None
    active_ingredient: Optional[str] = None
    strength: Optional[str] = None
    dosage_form: Optional[str] = None
    release_mechanism: Optional[str] = None
    quantity: Optional[int] = Field(default=None, ge=1, le=500)
    dosage_instructions: Optional[str] = None
    matched_medicine_id: Optional[str] = None
    confirm_verified: bool = True


class PrescriptionItemAdd(BaseModel):
    extracted_name: str = Field(min_length=1, max_length=220)
    brand_name: Optional[str] = None
    active_ingredient: Optional[str] = None
    strength: Optional[str] = None
    dosage_form: Optional[str] = None
    release_mechanism: Optional[str] = None
    quantity: Optional[int] = Field(default=None, ge=1, le=500)
    dosage_instructions: Optional[str] = None


class PrescriptionItemsPatchRequest(BaseModel):
    items: List[PrescriptionItemUpdate]
    new_items: List[PrescriptionItemAdd] = []
    deleted_item_ids: List[str] = []
    confirm_prescription_review: bool = False


class PrescriptionItemOut(BaseModel):
    id: str
    line_number: int
    raw_text: str
    extracted_name: str
    brand_name: Optional[str] = None
    active_ingredient: Optional[str]
    strength: Optional[str]
    dosage_form: Optional[str]
    release_mechanism: Optional[str]
    quantity: Optional[int]
    dosage_instructions: Optional[str]
    ocr_confidence: float
    matching_confidence: float
    review_status: MedicineReviewStatus
    safety_warning: Optional[str]
    matched_medicine_id: Optional[str]
    patient_corrected: bool

    model_config = {"from_attributes": True}

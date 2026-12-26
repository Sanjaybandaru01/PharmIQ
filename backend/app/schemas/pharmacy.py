"""Schemas for pharmacy registration and inventory management."""

from datetime import date
from typing import Optional

from pydantic import BaseModel, EmailStr, Field

from app.models.enums import StockFreshness


class PharmacyRegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    owner_name: str = Field(min_length=2, max_length=160)
    contact_number: str = Field(min_length=8, max_length=24)
    email: EmailStr
    address_line_1: str = Field(min_length=3, max_length=255)
    address_line_2: Optional[str] = None
    city: str = Field(min_length=2, max_length=100)
    state: str = Field(min_length=2, max_length=100)
    postal_code: str = Field(min_length=4, max_length=20)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    licence_number: str = Field(min_length=4, max_length=100)
    licence_type: str = "RETAIL_DRUG_LICENCE"
    issuing_authority: Optional[str] = "State Drug Control Department"
    business_registration_number: Optional[str] = None
    gstin: Optional[str] = None
    description: Optional[str] = None
    operating_hours: dict = Field(default_factory=lambda: {"mon_sat": "08:30 - 22:00", "sun": "09:30 - 20:00"})


class PharmacySettingsUpdate(BaseModel):
    name: Optional[str] = None
    contact_number: Optional[str] = None
    description: Optional[str] = None
    operating_hours: Optional[dict] = None
    stock_freshness_mode: Optional[StockFreshness] = None
    notification_preferences: Optional[dict] = None
    address_line_1: Optional[str] = Field(default=None, min_length=3, max_length=255)
    city: Optional[str] = Field(default=None, min_length=2, max_length=100)
    state: Optional[str] = Field(default=None, min_length=2, max_length=100)
    postal_code: Optional[str] = Field(default=None, min_length=3, max_length=20)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)


class InventoryCreateRequest(BaseModel):
    brand_id: str
    available_quantity: int = Field(ge=0)
    low_stock_threshold: int = Field(ge=0, default=10)
    selling_price: float = Field(ge=0)
    batch_number: Optional[str] = None
    expiry_date: Optional[date] = None
    stock_freshness: StockFreshness = StockFreshness.OWNER_CONFIRMED


class InventoryPatchRequest(BaseModel):
    available_quantity: Optional[int] = Field(default=None, ge=0)
    low_stock_threshold: Optional[int] = Field(default=None, ge=0)
    selling_price: Optional[float] = Field(default=None, ge=0)
    is_marked_unavailable: Optional[bool] = None
    stock_freshness: Optional[StockFreshness] = None
    batch_number: Optional[str] = None
    expiry_date: Optional[date] = None
    notes: Optional[str] = None

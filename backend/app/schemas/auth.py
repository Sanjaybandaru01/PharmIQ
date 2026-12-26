"""Pydantic request and response schemas for authentication and profiles."""

from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, EmailStr, Field

from app.models.enums import AccountStatus, UserRole


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    email: EmailStr
    mobile_number: str = Field(min_length=8, max_length=20)
    password: str = Field(min_length=8, max_length=128)
    role: UserRole = UserRole.PATIENT
    consent_accepted: bool = Field(description="Must accept terms and privacy policy")
    default_city: Optional[str] = None


class AdminSetupRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    email: EmailStr
    mobile_number: str = Field(min_length=8, max_length=20)
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    identifier: str = Field(description="Email or mobile number")
    password: str = Field(min_length=1)


class RefreshRequest(BaseModel):
    refresh_token: str


class VerifyOTPRequest(BaseModel):
    target: str
    otp_code: str = Field(min_length=4, max_length=10)
    purpose: str = "REGISTER"


class ForgotPasswordRequest(BaseModel):
    target: str


class ResetPasswordRequest(BaseModel):
    target: str
    otp_code: str
    new_password: str = Field(min_length=8, max_length=128)


class UserSummary(BaseModel):
    id: str
    full_name: str
    email: str
    mobile_number: str
    role: UserRole
    status: AccountStatus
    is_email_verified: bool
    is_mobile_verified: bool

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserSummary
    demo_otp_hint: Optional[str] = None


class PatientProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    default_city: Optional[str] = None
    selected_latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    selected_longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    selected_address: Optional[str] = Field(default=None, max_length=300)
    saved_addresses: Optional[list[dict]] = None
    saved_pharmacy_ids: Optional[list[str]] = None
    allergies_note: Optional[str] = None


class ConsentUpdateRequest(BaseModel):
    consent_type: str
    granted: bool


class SupportTicketCreate(BaseModel):
    category: str
    subject: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=5)

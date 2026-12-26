"""User, PatientProfile, Consent, RefreshToken, and OTP models."""

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, Enum, Float, ForeignKey, Index, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, SoftDeleteMixin, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import AccountStatus, UserRole


class User(Base, UUIDPrimaryKeyMixin, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "users"

    full_name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    mobile_number: Mapped[str] = mapped_column(String(24), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[UserRole] = mapped_column(Enum(UserRole, name="user_role_enum"), nullable=False, index=True)
    status: Mapped[AccountStatus] = mapped_column(
        Enum(AccountStatus, name="account_status_enum"),
        default=AccountStatus.ACTIVE,
        nullable=False,
    )
    is_email_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_mobile_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_login_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    patient_profile: Mapped[Optional["PatientProfile"]] = relationship(
        "PatientProfile", back_populates="user", uselist=False
    )
    pharmacy_memberships: Mapped[list["PharmacyMembership"]] = relationship(
        "PharmacyMembership", back_populates="user"
    )
    consents: Mapped[list["UserConsent"]] = relationship("UserConsent", back_populates="user")


class PatientProfile(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "patient_profiles"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    default_city: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    selected_latitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    selected_longitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    selected_address: Mapped[Optional[str]] = mapped_column(String(300), nullable=True)
    saved_addresses: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    saved_pharmacy_ids: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    recent_searches: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    date_of_birth: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    allergies_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    user: Mapped["User"] = relationship("User", back_populates="patient_profile")


class UserConsent(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "user_consents"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    consent_type: Mapped[str] = mapped_column(String(80), nullable=False)  # TERMS, PRIVACY, PRESCRIPTION_PROCESSING, NOTIFICATIONS
    consent_version: Mapped[str] = mapped_column(String(32), default="1.0", nullable=False)
    granted: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    ip_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    revoked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship("User", back_populates="consents")

    __table_args__ = (
        Index("ix_user_consents_user_type", "user_id", "consent_type"),
    )


class RefreshToken(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "refresh_tokens"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    token_jti: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    token_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class OTPVerification(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "otp_verifications"

    user_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True
    )
    target: Mapped[str] = mapped_column(String(255), index=True, nullable=False)  # mobile or email
    purpose: Mapped[str] = mapped_column(String(40), nullable=False)  # REGISTER, LOGIN, PASSWORD_RESET
    code_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    attempts: Mapped[int] = mapped_column(default=0, nullable=False)

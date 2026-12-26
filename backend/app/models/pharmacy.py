"""Pharmacy profiles, licences, memberships, and locations."""

from datetime import datetime
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, SoftDeleteMixin, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import PharmacyVerificationStatus, StockFreshness


class PharmacyProfile(Base, UUIDPrimaryKeyMixin, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "pharmacy_profiles"

    name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    owner_name: Mapped[str] = mapped_column(String(160), nullable=False)
    contact_number: Mapped[str] = mapped_column(String(24), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    business_registration_number: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    gstin: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    operating_hours: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    hours_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    verification_status: Mapped[PharmacyVerificationStatus] = mapped_column(
        Enum(PharmacyVerificationStatus, name="pharmacy_verification_status_enum"),
        default=PharmacyVerificationStatus.PENDING,
        nullable=False,
        index=True,
    )
    rejection_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    verified_by_admin_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    verified_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    stock_freshness_mode: Mapped[StockFreshness] = mapped_column(
        Enum(StockFreshness, name="stock_freshness_enum"),
        default=StockFreshness.OWNER_CONFIRMED,
        nullable=False,
    )
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata", nullable=False)
    week_start_day: Mapped[int] = mapped_column(Integer, default=0, nullable=False)  # 0=Monday .. 6=Sunday
    last_inventory_sync_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    notification_preferences: Mapped[dict] = mapped_column(
        JSON,
        default=lambda: {"in_app": True, "email": True, "sms": False, "low_stock_threshold": 10},
        nullable=False,
    )

    location: Mapped[Optional["PharmacyLocation"]] = relationship(
        "PharmacyLocation", back_populates="pharmacy", uselist=False
    )
    licences: Mapped[list["PharmacyLicence"]] = relationship(
        "PharmacyLicence", back_populates="pharmacy"
    )
    memberships: Mapped[list["PharmacyMembership"]] = relationship(
        "PharmacyMembership", back_populates="pharmacy"
    )
    inventory_items: Mapped[list["InventoryItem"]] = relationship(
        "InventoryItem", back_populates="pharmacy"
    )


class PharmacyLocation(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "pharmacy_locations"

    pharmacy_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("pharmacy_profiles.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    address_line_1: Mapped[str] = mapped_column(String(255), nullable=False)
    address_line_2: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    city: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    state: Mapped[str] = mapped_column(String(100), nullable=False)
    postal_code: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    country: Mapped[str] = mapped_column(String(80), default="India", nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)

    pharmacy: Mapped["PharmacyProfile"] = relationship("PharmacyProfile", back_populates="location")

    __table_args__ = (
        Index("ix_pharmacy_locations_lat_lng", "latitude", "longitude"),
    )


class PharmacyLicence(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "pharmacy_licences"

    pharmacy_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("pharmacy_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    licence_number: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    licence_type: Mapped[str] = mapped_column(String(80), default="RETAIL_DRUG_LICENCE", nullable=False)
    issuing_authority: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    document_object_key: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    valid_from: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    valid_until: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    verification_status: Mapped[PharmacyVerificationStatus] = mapped_column(
        Enum(PharmacyVerificationStatus, name="licence_verification_status_enum"),
        default=PharmacyVerificationStatus.PENDING,
        nullable=False,
    )
    review_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    reviewed_by_admin_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    pharmacy: Mapped["PharmacyProfile"] = relationship("PharmacyProfile", back_populates="licences")


class PharmacyMembership(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "pharmacy_memberships"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    pharmacy_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("pharmacy_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    membership_role: Mapped[str] = mapped_column(String(40), default="OWNER", nullable=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="pharmacy_memberships")
    pharmacy: Mapped["PharmacyProfile"] = relationship("PharmacyProfile", back_populates="memberships")

    __table_args__ = (
        UniqueConstraint("user_id", "pharmacy_id", name="uq_user_pharmacy_membership"),
    )

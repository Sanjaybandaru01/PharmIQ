"""Medicine catalogue, active ingredients, brands, manufacturers, and pharmacy inventory."""

from datetime import date, datetime
from typing import Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, SoftDeleteMixin, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import (
    CatalogueVerificationStatus,
    InventoryTxnType,
    StockFreshness,
    StockStatus,
)


class Manufacturer(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "manufacturers"

    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False, index=True)
    country: Mapped[str] = mapped_column(String(80), default="India", nullable=False)
    licence_code: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)

    brands: Mapped[list["MedicineBrand"]] = relationship("MedicineBrand", back_populates="manufacturer")


class MedicineCatalogue(Base, UUIDPrimaryKeyMixin, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "medicine_catalogue"

    generic_name: Mapped[str] = mapped_column(String(220), nullable=False, index=True)
    display_name: Mapped[str] = mapped_column(String(240), nullable=False, index=True)
    dosage_form: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    route: Mapped[str] = mapped_column(String(60), default="Oral", nullable=False)
    release_mechanism: Mapped[str] = mapped_column(String(80), default="Immediate Release", nullable=False)
    strength_summary: Mapped[str] = mapped_column(String(120), nullable=False)
    is_combination: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    schedule_category: Mapped[str] = mapped_column(String(40), default="H", nullable=False)
    requires_prescription: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    gst_rate_pct: Mapped[float] = mapped_column(Numeric(5, 2), default=0.0, nullable=False)
    therapeutic_category: Mapped[str] = mapped_column(String(120), default="General", nullable=False, index=True)
    formulation_signature: Mapped[str] = mapped_column(String(512), unique=True, nullable=False, index=True)
    verification_status: Mapped[CatalogueVerificationStatus] = mapped_column(
        Enum(CatalogueVerificationStatus, name="catalogue_verification_enum"),
        default=CatalogueVerificationStatus.VERIFIED,
        nullable=False,
    )

    ingredients: Mapped[list["MedicineIngredient"]] = relationship(
        "MedicineIngredient", back_populates="medicine", cascade="all, delete-orphan"
    )
    brands: Mapped[list["MedicineBrand"]] = relationship("MedicineBrand", back_populates="medicine")


class MedicineIngredient(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "medicine_ingredients"

    medicine_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("medicine_catalogue.id", ondelete="CASCADE"), index=True, nullable=False
    )
    ingredient_name: Mapped[str] = mapped_column(String(180), nullable=False, index=True)
    normalized_name: Mapped[str] = mapped_column(String(180), nullable=False, index=True)
    strength_value: Mapped[float] = mapped_column(Float, nullable=False)
    strength_unit: Mapped[str] = mapped_column(String(24), nullable=False)
    salt_form: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)

    medicine: Mapped["MedicineCatalogue"] = relationship("MedicineCatalogue", back_populates="ingredients")

    __table_args__ = (
        UniqueConstraint(
            "medicine_id",
            "normalized_name",
            "strength_value",
            "strength_unit",
            name="uq_medicine_ingredient_strength",
        ),
    )


class MedicineBrand(Base, UUIDPrimaryKeyMixin, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "medicine_brands"

    medicine_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("medicine_catalogue.id", ondelete="CASCADE"), index=True, nullable=False
    )
    manufacturer_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("manufacturers.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    brand_name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    pack_size: Mapped[str] = mapped_column(String(60), default="10 units", nullable=False)
    mrp_reference_price: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    gtin_code: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    is_bioequivalent_verified: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    medicine: Mapped["MedicineCatalogue"] = relationship("MedicineCatalogue", back_populates="brands")
    manufacturer: Mapped["Manufacturer"] = relationship("Manufacturer", back_populates="brands")
    inventory_items: Mapped[list["InventoryItem"]] = relationship("InventoryItem", back_populates="brand")

    __table_args__ = (
        UniqueConstraint("medicine_id", "brand_name", "pack_size", name="uq_brand_medicine_pack"),
    )


class InventoryItem(Base, UUIDPrimaryKeyMixin, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "inventory_items"

    pharmacy_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("pharmacy_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    brand_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("medicine_brands.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    available_quantity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    selling_price: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    stock_status: Mapped[StockStatus] = mapped_column(
        Enum(StockStatus, name="stock_status_enum"),
        default=StockStatus.IN_STOCK,
        nullable=False,
        index=True,
    )
    stock_freshness: Mapped[StockFreshness] = mapped_column(
        Enum(StockFreshness, name="inventory_freshness_enum"),
        default=StockFreshness.OWNER_CONFIRMED,
        nullable=False,
    )
    is_marked_unavailable: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_confirmed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    pharmacy: Mapped["PharmacyProfile"] = relationship("PharmacyProfile", back_populates="inventory_items")
    brand: Mapped["MedicineBrand"] = relationship("MedicineBrand", back_populates="inventory_items")
    batches: Mapped[list["InventoryBatch"]] = relationship(
        "InventoryBatch", back_populates="inventory_item", cascade="all, delete-orphan"
    )
    transactions: Mapped[list["InventoryTransaction"]] = relationship(
        "InventoryTransaction", back_populates="inventory_item"
    )

    __table_args__ = (
        UniqueConstraint("pharmacy_id", "brand_id", name="uq_pharmacy_brand_inventory"),
        CheckConstraint("available_quantity >= 0", name="ck_inventory_available_non_negative"),
        CheckConstraint("selling_price >= 0", name="ck_inventory_price_non_negative"),
    )


class InventoryBatch(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "inventory_batches"

    inventory_item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("inventory_items.id", ondelete="CASCADE"), index=True, nullable=False
    )
    batch_number: Mapped[str] = mapped_column(String(80), nullable=False)
    expiry_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_cost: Mapped[Optional[float]] = mapped_column(Numeric(10, 2), nullable=True)

    inventory_item: Mapped["InventoryItem"] = relationship("InventoryItem", back_populates="batches")

    __table_args__ = (
        UniqueConstraint("inventory_item_id", "batch_number", name="uq_inventory_batch_num"),
        CheckConstraint("quantity >= 0", name="ck_batch_quantity_non_negative"),
    )


class InventoryTransaction(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "inventory_transactions"

    inventory_item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("inventory_items.id", ondelete="CASCADE"), index=True, nullable=False
    )
    medicine_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("medicine_catalogue.id", ondelete="SET NULL"), index=True, nullable=True
    )
    pharmacy_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("pharmacy_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    actor_user_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    txn_type: Mapped[InventoryTxnType] = mapped_column(
        Enum(InventoryTxnType, name="inventory_txn_type_enum"), nullable=False
    )
    quantity_delta: Mapped[int] = mapped_column(Integer, nullable=False)
    previous_stock: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    balance_after: Mapped[int] = mapped_column(Integer, nullable=False)
    reference_id: Mapped[Optional[str]] = mapped_column(String(64), index=True, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    inventory_item: Mapped["InventoryItem"] = relationship("InventoryItem", back_populates="transactions")

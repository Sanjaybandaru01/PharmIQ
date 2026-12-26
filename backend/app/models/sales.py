"""Sales and SaleItem models for pharmacy billing and immutable transaction history."""

from typing import Optional

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Sale(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "sales"

    pharmacy_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("pharmacy_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    bill_number: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    customer_name: Mapped[str] = mapped_column(String(160), default="Walk-in Customer", nullable=False)
    customer_contact: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    total_quantity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    subtotal: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    discount_amount: Mapped[float] = mapped_column(Numeric(10, 2), default=0.0, nullable=False)
    tax_amount: Mapped[float] = mapped_column(Numeric(10, 2), default=0.0, nullable=False)
    final_amount: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="COMPLETED", nullable=False, index=True)
    created_by: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    items: Mapped[list["SaleItem"]] = relationship(
        "SaleItem", back_populates="sale", cascade="all, delete-orphan"
    )

    __table_args__ = (
        UniqueConstraint("pharmacy_id", "idempotency_key", name="uq_pharmacy_sale_idempotency"),
        CheckConstraint("subtotal >= 0", name="ck_sale_subtotal_non_negative"),
        CheckConstraint("discount_amount >= 0", name="ck_sale_discount_non_negative"),
        CheckConstraint("tax_amount >= 0", name="ck_sale_tax_non_negative"),
        CheckConstraint("final_amount >= 0", name="ck_sale_final_non_negative"),
    )


class SaleItem(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "sale_items"

    sale_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("sales.id", ondelete="CASCADE"), index=True, nullable=False
    )
    inventory_item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("inventory_items.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    medicine_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("medicine_catalogue.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    brand_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("medicine_brands.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    medicine_name_snapshot: Mapped[str] = mapped_column(String(240), nullable=False)
    brand_name_snapshot: Mapped[str] = mapped_column(String(200), nullable=False)
    strength_snapshot: Mapped[str] = mapped_column(String(120), nullable=False)
    dosage_form_snapshot: Mapped[str] = mapped_column(String(80), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    tax_rate_pct: Mapped[float] = mapped_column(Numeric(5, 2), default=0.0, nullable=False)
    tax_amount: Mapped[float] = mapped_column(Numeric(10, 2), default=0.0, nullable=False)
    line_total: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)

    sale: Mapped["Sale"] = relationship("Sale", back_populates="items")

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_sale_item_qty_positive"),
        CheckConstraint("unit_price >= 0", name="ck_sale_item_price_non_negative"),
    )

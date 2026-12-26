"""Prescriptions, extracted prescription items, and AI processing jobs."""

from datetime import datetime
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, SoftDeleteMixin, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import AIJobStatus, MedicineReviewStatus, PrescriptionStatus


class Prescription(Base, UUIDPrimaryKeyMixin, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "prescriptions"

    patient_user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(100), nullable=False)
    storage_object_key: Mapped[str] = mapped_column(String(512), nullable=False)
    status: Mapped[PrescriptionStatus] = mapped_column(
        Enum(PrescriptionStatus, name="prescription_status_enum"),
        default=PrescriptionStatus.UPLOADED,
        nullable=False,
        index=True,
    )
    prescriber_name: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    prescribed_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    patient_confirmed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    items: Mapped[list["PrescriptionItem"]] = relationship(
        "PrescriptionItem", back_populates="prescription", cascade="all, delete-orphan"
    )
    ai_jobs: Mapped[list["AIProcessingJob"]] = relationship(
        "AIProcessingJob", back_populates="prescription"
    )


class PrescriptionItem(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "prescription_items"

    prescription_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("prescriptions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    line_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    raw_text: Mapped[str] = mapped_column(Text, nullable=False)
    extracted_name: Mapped[str] = mapped_column(String(220), nullable=False)
    brand_name: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    active_ingredient: Mapped[Optional[str]] = mapped_column(String(220), nullable=True)
    strength: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    dosage_form: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    release_mechanism: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    quantity: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    dosage_instructions: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    ocr_confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    matching_confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    review_status: Mapped[MedicineReviewStatus] = mapped_column(
        Enum(MedicineReviewStatus, name="medicine_review_status_enum"),
        default=MedicineReviewStatus.NEEDS_REVIEW,
        nullable=False,
    )
    safety_warning: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    matched_medicine_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("medicine_catalogue.id", ondelete="SET NULL"), nullable=True
    )
    patient_corrected: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    original_extracted_snapshot: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)

    prescription: Mapped["Prescription"] = relationship("Prescription", back_populates="items")


class AIProcessingJob(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "ai_processing_jobs"

    prescription_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("prescriptions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    input_reference: Mapped[str] = mapped_column(String(512), nullable=False)
    provider_name: Mapped[str] = mapped_column(String(100), nullable=False)
    model_version: Mapped[str] = mapped_column(String(80), nullable=False)
    status: Mapped[AIJobStatus] = mapped_column(
        Enum(AIJobStatus, name="ai_job_status_enum"),
        default=AIJobStatus.QUEUED,
        nullable=False,
        index=True,
    )
    extracted_structured_data: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    confidence_scores: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    user_corrections: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    requires_professional_review: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    processing_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    prescription: Mapped["Prescription"] = relationship("Prescription", back_populates="ai_jobs")

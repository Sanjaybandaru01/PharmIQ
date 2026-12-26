"""Strict domain enums for PHARMIQ."""

import enum


class UserRole(str, enum.Enum):
    """Exactly three application user roles. AI is never a user role."""

    PATIENT = "PATIENT"
    PHARMACY_OWNER = "PHARMACY_OWNER"
    ADMIN = "ADMIN"


class AccountStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    PENDING_VERIFICATION = "PENDING_VERIFICATION"
    SUSPENDED = "SUSPENDED"
    DELETION_REQUESTED = "DELETION_REQUESTED"
    DELETED = "DELETED"


class PharmacyVerificationStatus(str, enum.Enum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    SUSPENDED = "SUSPENDED"


class StockFreshness(str, enum.Enum):
    POS_SYNCHRONISED = "POS_SYNCHRONISED"
    OWNER_CONFIRMED = "OWNER_CONFIRMED"
    STALE = "STALE"


class StockStatus(str, enum.Enum):
    IN_STOCK = "IN_STOCK"
    LOW_STOCK = "LOW_STOCK"
    OUT_OF_STOCK = "OUT_OF_STOCK"
    UNAVAILABLE = "UNAVAILABLE"


class InventoryTxnType(str, enum.Enum):
    STOCK_IN = "STOCK_IN"
    ADJUSTMENT = "ADJUSTMENT"
    SALE = "SALE"
    EXPIRED_WRITE_OFF = "EXPIRED_WRITE_OFF"


class PrescriptionStatus(str, enum.Enum):
    UPLOADED = "UPLOADED"
    PROCESSING = "PROCESSING"
    REVIEW_REQUIRED = "REVIEW_REQUIRED"
    CONFIRMED_BY_PATIENT = "CONFIRMED_BY_PATIENT"
    FAILED = "FAILED"


class MedicineReviewStatus(str, enum.Enum):
    NEEDS_REVIEW = "NEEDS_REVIEW"
    LOW_CONFIDENCE = "LOW_CONFIDENCE"
    PATIENT_VERIFIED = "PATIENT_VERIFIED"
    PROFESSIONAL_VERIFICATION_REQUIRED = "PROFESSIONAL_VERIFICATION_REQUIRED"


class AIJobStatus(str, enum.Enum):
    QUEUED = "QUEUED"
    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    REVIEW_REQUIRED = "REVIEW_REQUIRED"
    FAILED = "FAILED"


class CatalogueVerificationStatus(str, enum.Enum):
    VERIFIED = "VERIFIED"
    PENDING_REVIEW = "PENDING_REVIEW"
    DEPRECATED = "DEPRECATED"


class NotificationType(str, enum.Enum):
    OTP = "OTP"
    PRESCRIPTION_PROCESSED = "PRESCRIPTION_PROCESSED"
    PRESCRIPTION_REVIEW_REQUIRED = "PRESCRIPTION_REVIEW_REQUIRED"
    LOW_INVENTORY = "LOW_INVENTORY"
    PHARMACY_VERIFICATION = "PHARMACY_VERIFICATION"


class SupportTicketStatus(str, enum.Enum):
    OPEN = "OPEN"
    IN_PROGRESS = "IN_PROGRESS"
    RESOLVED = "RESOLVED"
    CLOSED = "CLOSED"

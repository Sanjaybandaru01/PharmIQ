"""Export all ORM models so Alembic and SQLAlchemy metadata discover them."""

from app.models.enums import (
    AIJobStatus,
    AccountStatus,
    CatalogueVerificationStatus,
    InventoryTxnType,
    MedicineReviewStatus,
    NotificationType,
    PharmacyVerificationStatus,
    PrescriptionStatus,
    StockFreshness,
    StockStatus,
    SupportTicketStatus,
    UserRole,
)
from app.models.medicine import (
    InventoryBatch,
    InventoryItem,
    InventoryTransaction,
    Manufacturer,
    MedicineBrand,
    MedicineCatalogue,
    MedicineIngredient,
)
from app.models.operations import AuditLog, Notification, SupportTicket
from app.models.pharmacy import (
    PharmacyLicence,
    PharmacyLocation,
    PharmacyMembership,
    PharmacyProfile,
)
from app.models.prescription import AIProcessingJob, Prescription, PrescriptionItem
from app.models.sales import Sale, SaleItem
from app.models.user import OTPVerification, PatientProfile, RefreshToken, User, UserConsent

__all__ = [
    "AIJobStatus",
    "AIProcessingJob",
    "AccountStatus",
    "AuditLog",
    "CatalogueVerificationStatus",
    "InventoryBatch",
    "InventoryItem",
    "InventoryTransaction",
    "InventoryTxnType",
    "Manufacturer",
    "MedicineBrand",
    "MedicineCatalogue",
    "MedicineIngredient",
    "MedicineReviewStatus",
    "Notification",
    "NotificationType",
    "OTPVerification",
    "PatientProfile",
    "PharmacyLicence",
    "PharmacyLocation",
    "PharmacyMembership",
    "PharmacyProfile",
    "PharmacyVerificationStatus",
    "Prescription",
    "PrescriptionItem",
    "PrescriptionStatus",
    "RefreshToken",
    "Sale",
    "SaleItem",
    "StockFreshness",
    "StockStatus",
    "SupportTicket",
    "SupportTicketStatus",
    "User",
    "UserConsent",
    "UserRole",
]

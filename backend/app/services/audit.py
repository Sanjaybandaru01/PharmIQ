"""Audit logging service for sensitive actions and compliance."""

from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.operations import AuditLog
from app.models.user import User


def record_audit_log(
    db: Session,
    *,
    action: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    actor: Optional[User] = None,
    ip_address: Optional[str] = None,
    details: Optional[dict[str, Any]] = None,
) -> AuditLog:
    """Persist an immutable audit trail entry."""
    entry = AuditLog(
        actor_user_id=actor.id if actor else None,
        actor_role=actor.role.value if actor else "SYSTEM",
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        ip_address=ip_address,
        details=details or {},
    )
    db.add(entry)
    return entry

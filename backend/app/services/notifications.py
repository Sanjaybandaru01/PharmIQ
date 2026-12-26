"""Modular notification service supporting in-app, SMS, email, and push adapters."""

from abc import ABC, abstractmethod
import logging
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.enums import NotificationType
from app.models.operations import Notification

logger = logging.getLogger("pharmiq.notifications")


class NotificationChannelProvider(ABC):
    """Interface for external delivery channels (SMS, Email, Push)."""

    @abstractmethod
    def send(self, recipient: str, title: str, message: str) -> bool:
        """Deliver notification and return success flag."""


class MockConsoleChannelProvider(NotificationChannelProvider):
    """Safe local/demo provider that logs delivery without external credentials."""

    def __init__(self, channel_name: str):
        self.channel_name = channel_name

    def send(self, recipient: str, title: str, message: str) -> bool:
        logger.info("[MOCK %s] To=%s | %s: %s", self.channel_name, recipient, title, message)
        return True


def create_notification(
    db: Session,
    *,
    user_id: str,
    notification_type: NotificationType,
    title: str,
    message: str,
    metadata: Optional[dict[str, Any]] = None,
    external_recipient: Optional[str] = None,
    send_sms: bool = False,
    send_email: bool = False,
) -> Notification:
    """Create an in-app notification and optionally dispatch modular external channels."""
    notif = Notification(
        user_id=user_id,
        notification_type=notification_type,
        channel="IN_APP",
        title=title,
        message=message,
        metadata_json=metadata or {},
    )
    db.add(notif)

    settings = get_settings()
    if send_sms and external_recipient:
        sms_provider = MockConsoleChannelProvider(f"SMS:{settings.SMS_PROVIDER}")
        sms_provider.send(external_recipient, title, message)
    if send_email and external_recipient:
        email_provider = MockConsoleChannelProvider(f"EMAIL:{settings.EMAIL_PROVIDER}")
        email_provider.send(external_recipient, title, message)

    return notif

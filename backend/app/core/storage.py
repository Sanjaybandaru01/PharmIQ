"""Protected private object storage abstraction for prescription images and pharmacy licences."""

from abc import ABC, abstractmethod
from pathlib import Path
import re
import uuid

from app.core.config import get_settings
from app.core.security import generate_signed_file_token


ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".pdf"}
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB


class ObjectStorageProvider(ABC):
    """Abstract interface for private object storage (local vault or S3-compatible)."""

    @abstractmethod
    def save_bytes(self, category: str, owner_id: str, filename: str, data: bytes) -> str:
        """Persist bytes securely and return the internal object key."""

    @abstractmethod
    def read_bytes(self, object_key: str) -> bytes:
        """Read bytes for a stored object key."""

    @abstractmethod
    def delete_object(self, object_key: str) -> None:
        """Delete a stored object."""

    @abstractmethod
    def get_signed_access_url(self, object_key: str, viewer_user_id: str) -> str:
        """Return a short-lived signed URL for authorised file access."""


class LocalPrivateStorage(ObjectStorageProvider):
    """Stores sensitive files in a private directory not served statically."""

    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def _sanitize_ext(filename: str) -> str:
        ext = Path(filename).suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise ValueError(f"Unsupported file extension '{ext}'. Allowed: {sorted(ALLOWED_EXTENSIONS)}")
        return ext

    @staticmethod
    def _sanitize_segment(segment: str) -> str:
        return re.sub(r"[^a-zA-Z0-9_-]", "", segment)

    def save_bytes(self, category: str, owner_id: str, filename: str, data: bytes) -> str:
        if len(data) > MAX_UPLOAD_BYTES:
            raise ValueError("File exceeds maximum allowed size of 10 MB")
        if len(data) == 0:
            raise ValueError("Uploaded file is empty")
        ext = self._sanitize_ext(filename)
        cat = self._sanitize_segment(category)
        own = self._sanitize_segment(owner_id)
        obj_name = f"{uuid.uuid4().hex}{ext}"
        object_key = f"{cat}/{own}/{obj_name}"
        target = (self.root / object_key).resolve()
        if not str(target).startswith(str(self.root)):
            raise ValueError("Invalid storage path")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return object_key

    def read_bytes(self, object_key: str) -> bytes:
        target = (self.root / object_key).resolve()
        if not str(target).startswith(str(self.root)) or not target.exists():
            raise FileNotFoundError(f"Object not found: {object_key}")
        return target.read_bytes()

    def delete_object(self, object_key: str) -> None:
        target = (self.root / object_key).resolve()
        if str(target).startswith(str(self.root)) and target.exists():
            target.unlink()

    def get_signed_access_url(self, object_key: str, viewer_user_id: str) -> str:
        settings = get_settings()
        sig, exp = generate_signed_file_token(object_key, viewer_user_id)
        return f"{settings.API_V1_PREFIX}/files/access?key={object_key}&uid={viewer_user_id}&exp={exp}&sig={sig}"


def get_storage_provider() -> ObjectStorageProvider:
    """Factory returning the configured storage provider."""
    settings = get_settings()
    return LocalPrivateStorage(settings.storage_root)

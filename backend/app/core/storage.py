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

    @staticmethod
    def validate_and_build_key(category: str, owner_id: str, filename: str, data: bytes) -> str:
        """Validate upload constraints and construct a sanitized private object key."""
        if len(data) > MAX_UPLOAD_BYTES:
            raise ValueError("File exceeds maximum allowed size of 10 MB")
        if len(data) == 0:
            raise ValueError("Uploaded file is empty")
        ext = Path(filename).suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise ValueError(f"Unsupported file extension '{ext}'. Allowed: {sorted(ALLOWED_EXTENSIONS)}")
        cat = re.sub(r"[^a-zA-Z0-9_-]", "", category)
        own = re.sub(r"[^a-zA-Z0-9_-]", "", owner_id)
        obj_name = f"{uuid.uuid4().hex}{ext}"
        return f"{cat}/{own}/{obj_name}"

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

    def save_bytes(self, category: str, owner_id: str, filename: str, data: bytes) -> str:
        object_key = self.validate_and_build_key(category, owner_id, filename, data)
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


class S3PrivateStorage(ObjectStorageProvider):
    """Stores sensitive files in a private S3-compatible bucket (AWS S3, R2, Supabase S3)."""

    def __init__(
        self,
        bucket_name: str,
        region: str = "ap-south-1",
        endpoint_url: str = "",
        access_key_id: str = "",
        secret_access_key: str = "",
    ):
        import boto3

        if not bucket_name:
            raise ValueError("S3_BUCKET_NAME must be configured when STORAGE_BACKEND=s3")
        client_kwargs: dict = {"region_name": region or "ap-south-1"}
        if endpoint_url:
            client_kwargs["endpoint_url"] = endpoint_url
        if access_key_id and secret_access_key:
            client_kwargs["aws_access_key_id"] = access_key_id
            client_kwargs["aws_secret_access_key"] = secret_access_key
        self.bucket = bucket_name
        self.client = boto3.client("s3", **client_kwargs)

    def save_bytes(self, category: str, owner_id: str, filename: str, data: bytes) -> str:
        object_key = self.validate_and_build_key(category, owner_id, filename, data)
        self.client.put_object(Bucket=self.bucket, Key=object_key, Body=data)
        return object_key

    def read_bytes(self, object_key: str) -> bytes:
        from botocore.exceptions import ClientError

        try:
            resp = self.client.get_object(Bucket=self.bucket, Key=object_key)
            return resp["Body"].read()
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code in ("NoSuchKey", "404", "NotFound"):
                raise FileNotFoundError(f"Object not found: {object_key}") from exc
            raise

    def delete_object(self, object_key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=object_key)

    def get_signed_access_url(self, object_key: str, viewer_user_id: str) -> str:
        settings = get_settings()
        sig, exp = generate_signed_file_token(object_key, viewer_user_id)
        return f"{settings.API_V1_PREFIX}/files/access?key={object_key}&uid={viewer_user_id}&exp={exp}&sig={sig}"


def get_storage_provider() -> ObjectStorageProvider:
    """Factory returning the configured storage provider."""
    settings = get_settings()
    if (settings.STORAGE_BACKEND or "").strip().lower() == "s3":
        return S3PrivateStorage(
            bucket_name=settings.S3_BUCKET_NAME,
            region=settings.S3_REGION,
            endpoint_url=settings.S3_ENDPOINT_URL,
            access_key_id=settings.S3_ACCESS_KEY_ID,
            secret_access_key=settings.S3_SECRET_ACCESS_KEY,
        )
    return LocalPrivateStorage(settings.storage_root)

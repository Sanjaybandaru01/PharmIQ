"""Protected private object storage abstraction for prescription images and pharmacy licences."""

from abc import ABC, abstractmethod
import asyncio
from concurrent.futures import ThreadPoolExecutor
import mimetypes
from pathlib import Path
import re
import uuid

import httpx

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


class SupabasePrivateStorage(ObjectStorageProvider):
    """Stores sensitive files in a private Supabase Storage bucket using service-role auth."""

    def __init__(self, supabase_url: str, service_role_key: str, bucket_name: str):
        if not supabase_url or not service_role_key or not bucket_name:
            raise ValueError(
                "SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_STORAGE_BUCKET must be configured when STORAGE_BACKEND=supabase"
            )
        self.base_url = supabase_url.rstrip("/")
        self.service_role_key = service_role_key
        self.bucket = bucket_name

    def _headers(self, content_type: str | None = None) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {self.service_role_key}",
            "apikey": self.service_role_key,
        }
        if content_type:
            headers["Content-Type"] = content_type
        return headers

    def save_bytes(self, category: str, owner_id: str, filename: str, data: bytes) -> str:
        object_key = self.validate_and_build_key(category, owner_id, filename, data)
        media_type, _ = mimetypes.guess_type(filename)
        url = f"{self.base_url}/storage/v1/object/{self.bucket}/{object_key}"
        resp = httpx.post(
            url,
            headers={**self._headers(media_type or "application/octet-stream"), "x-upsert": "true"},
            content=data,
            timeout=30.0,
        )
        if resp.status_code >= 400:
            raise ValueError(f"Private storage upload failed ({resp.status_code})")
        return object_key

    def read_bytes(self, object_key: str) -> bytes:
        url = f"{self.base_url}/storage/v1/object/authenticated/{self.bucket}/{object_key}"
        resp = httpx.get(url, headers=self._headers(), timeout=30.0)
        if resp.status_code == 404:
            raise FileNotFoundError(f"Object not found: {object_key}")
        resp.raise_for_status()
        return resp.content

    def delete_object(self, object_key: str) -> None:
        url = f"{self.base_url}/storage/v1/object/{self.bucket}"
        resp = httpx.delete(
            url,
            headers=self._headers("application/json"),
            json={"prefixes": [object_key]},
            timeout=15.0,
        )
        if resp.status_code >= 400 and resp.status_code != 404:
            resp.raise_for_status()

    def get_signed_access_url(self, object_key: str, viewer_user_id: str) -> str:
        settings = get_settings()
        sig, exp = generate_signed_file_token(object_key, viewer_user_id)
        return f"{settings.API_V1_PREFIX}/files/access?key={object_key}&uid={viewer_user_id}&exp={exp}&sig={sig}"


class VercelBlobPrivateStorage(ObjectStorageProvider):
    """Stores sensitive files in a private Vercel Blob store using BLOB_READ_WRITE_TOKEN."""

    def __init__(self, token: str = ""):
        import os

        self.token = token.strip() or None
        if self.token and not os.environ.get("BLOB_READ_WRITE_TOKEN"):
            os.environ["BLOB_READ_WRITE_TOKEN"] = self.token

    @staticmethod
    def _run_sync(fn, *args, **kwargs):
        try:
            asyncio.get_running_loop()
            with ThreadPoolExecutor(max_workers=1) as pool:
                return pool.submit(fn, *args, **kwargs).result()
        except RuntimeError:
            return fn(*args, **kwargs)

    def save_bytes(self, category: str, owner_id: str, filename: str, data: bytes) -> str:
        from vercel.blob import sync as vblob

        object_key = self.validate_and_build_key(category, owner_id, filename, data)
        media_type, _ = mimetypes.guess_type(filename)
        self._run_sync(
            vblob.put_blob,
            object_key,
            data,
            access="private",
            content_type=media_type or "application/octet-stream",
            add_random_suffix=False,
            allow_overwrite=True,
        )
        return object_key

    def read_bytes(self, object_key: str) -> bytes:
        from vercel.blob import BlobNotFoundError, sync as vblob

        try:
            result = self._run_sync(vblob.get_blob, object_key, access="private")
            return result.body
        except BlobNotFoundError as exc:
            raise FileNotFoundError(f"Object not found: {object_key}") from exc

    def delete_object(self, object_key: str) -> None:
        from vercel.blob import sync as vblob

        self._run_sync(vblob.delete_blob, object_key)

    def get_signed_access_url(self, object_key: str, viewer_user_id: str) -> str:
        settings = get_settings()
        sig, exp = generate_signed_file_token(object_key, viewer_user_id)
        return f"{settings.API_V1_PREFIX}/files/access?key={object_key}&uid={viewer_user_id}&exp={exp}&sig={sig}"


def get_storage_provider() -> ObjectStorageProvider:
    """Factory returning the configured storage provider."""
    settings = get_settings()
    backend = (settings.STORAGE_BACKEND or "local_private").strip().lower()
    if backend == "vercel_blob":
        return VercelBlobPrivateStorage(token=settings.BLOB_READ_WRITE_TOKEN)
    if backend == "supabase":
        return SupabasePrivateStorage(
            supabase_url=settings.SUPABASE_URL,
            service_role_key=settings.SUPABASE_SERVICE_ROLE_KEY,
            bucket_name=settings.SUPABASE_STORAGE_BUCKET,
        )
    if backend == "s3":
        return S3PrivateStorage(
            bucket_name=settings.S3_BUCKET_NAME,
            region=settings.S3_REGION,
            endpoint_url=settings.S3_ENDPOINT_URL,
            access_key_id=settings.S3_ACCESS_KEY_ID,
            secret_access_key=settings.S3_SECRET_ACCESS_KEY,
        )
    if settings.is_vercel and settings.ENVIRONMENT.strip().lower() == "production":
        raise ValueError(
            "local_private storage is not persistent in Vercel production. Configure STORAGE_BACKEND=vercel_blob, supabase, or s3."
        )
    return LocalPrivateStorage(settings.storage_root)

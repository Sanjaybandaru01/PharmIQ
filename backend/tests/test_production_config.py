"""Tests for cloud/production & Vercel serverless deployment configuration."""

from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
import pytest

from app.core.config import Settings
from app.core.storage import (
    LocalPrivateStorage,
    ObjectStorageProvider,
    S3PrivateStorage,
    SupabasePrivateStorage,
    VercelBlobPrivateStorage,
    get_storage_provider,
)
from app.main import app as fastapi_app


def test_database_url_normalization_and_cors_trailing_slash():
    s1 = Settings(
        DATABASE_URL="postgres://user:pass@db.example.com:5432/pharmiq",
        CORS_ORIGINS="https://pharmiq-platform.vercel.app/, http://localhost:3000 ",
    )
    assert s1.sqlalchemy_database_url == "postgresql+psycopg://user:pass@db.example.com:5432/pharmiq"
    assert s1.is_postgres is True
    assert s1.cors_origins_list == ["https://pharmiq-platform.vercel.app", "http://localhost:3000"]

    s2 = Settings(DATABASE_URL="postgresql://user:pass@db.example.com:5432/pharmiq")
    assert s2.sqlalchemy_database_url == "postgresql+psycopg://user:pass@db.example.com:5432/pharmiq"

    s3 = Settings(DATABASE_URL="sqlite:///./pharmiq_local.db")
    assert s3.sqlalchemy_database_url == "sqlite:///./pharmiq_local.db"
    assert s3.is_postgres is False


def test_storage_provider_selects_vercel_blob_supabase_s3_and_blocks_ephemeral_on_vercel_prod():
    key = ObjectStorageProvider.validate_and_build_key("prescriptions", "user-1", "rx.png", b"pngbytes")
    assert key.startswith("prescriptions/user-1/") and key.endswith(".png")

    # Vercel Blob private storage selection + upload/read
    class _BlobNotFound(Exception):
        pass

    def _fake_put_blob(pathname, body, *, access, content_type=None, add_random_suffix=False, allow_overwrite=False):
        assert access == "private"
        assert add_random_suffix is False
        assert allow_overwrite is True
        return MagicMock(pathname=pathname)

    def _fake_get_blob(url_or_pathname, *, access):
        assert access == "private"
        return MagicMock(body=b"blob-rx")

    mock_sync = MagicMock()
    mock_sync.put_blob.side_effect = _fake_put_blob
    mock_sync.get_blob.side_effect = _fake_get_blob
    mock_blob_mod = MagicMock(sync=mock_sync, BlobNotFoundError=_BlobNotFound)
    mock_vercel_pkg = MagicMock(blob=mock_blob_mod)
    with patch.dict("sys.modules", {"vercel": mock_vercel_pkg, "vercel.blob": mock_blob_mod}):
        vb_settings = Settings(STORAGE_BACKEND="vercel_blob", BLOB_READ_WRITE_TOKEN="vercel_blob_rw_test")
        with patch("app.core.storage.get_settings", return_value=vb_settings):
            vb_provider = get_storage_provider()
            assert isinstance(vb_provider, VercelBlobPrivateStorage)
            vkey = vb_provider.save_bytes("prescriptions", "u1", "rx.png", b"pngbytes")
            assert vkey.startswith("prescriptions/u1/")
            mock_sync.put_blob.assert_called_once()
            assert vb_provider.read_bytes(vkey) == b"blob-rx"
            assert "/files/access?" in vb_provider.get_signed_access_url(vkey, "u1")

    # S3 provider selection
    mock_client = MagicMock()
    mock_boto3 = MagicMock()
    mock_boto3.client.return_value = mock_client
    with patch.dict("sys.modules", {"boto3": mock_boto3}):
        s3_settings = Settings(
            STORAGE_BACKEND="s3",
            S3_BUCKET_NAME="pharmiq-private-vault",
            S3_REGION="ap-south-1",
            S3_ACCESS_KEY_ID="AKIA_TEST",
            S3_SECRET_ACCESS_KEY="SECRET_TEST",
        )
        with patch("app.core.storage.get_settings", return_value=s3_settings):
            provider = get_storage_provider()
            assert isinstance(provider, S3PrivateStorage)
            saved_key = provider.save_bytes("prescriptions", "u1", "scan.pdf", b"%PDF-1.4")
            assert saved_key.startswith("prescriptions/u1/")
            mock_client.put_object.assert_called_once()
            signed = provider.get_signed_access_url(saved_key, "u1")
            assert "/files/access?" in signed

    # Supabase private storage provider selection + upload/read
    supa_settings = Settings(
        STORAGE_BACKEND="supabase",
        SUPABASE_URL="https://demo.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY="service-role-placeholder",
        SUPABASE_STORAGE_BUCKET="pharmiq-private-documents",
    )
    with patch("app.core.storage.get_settings", return_value=supa_settings):
        supa_provider = get_storage_provider()
        assert isinstance(supa_provider, SupabasePrivateStorage)
        mock_post_resp = MagicMock(status_code=200)
        mock_get_resp = MagicMock(status_code=200, content=b"rx-bytes")
        with patch("app.core.storage.httpx.post", return_value=mock_post_resp) as m_post, patch(
            "app.core.storage.httpx.get", return_value=mock_get_resp
        ) as m_get:
            skey = supa_provider.save_bytes("licences", "owner-1", "licence.pdf", b"%PDF-1.4")
            assert skey.startswith("licences/owner-1/")
            m_post.assert_called_once()
            assert supa_provider.read_bytes(skey) == b"rx-bytes"
            m_get.assert_called_once()
            assert "/files/access?" in supa_provider.get_signed_access_url(skey, "owner-1")

    # Vercel production must reject ephemeral local_private filesystem storage
    ephemeral_prod = Settings(ENVIRONMENT="production", STORAGE_BACKEND="local_private")
    with patch("app.core.storage.get_settings", return_value=ephemeral_prod), patch.dict("os.environ", {"VERCEL": "1"}):
        with pytest.raises(ValueError, match="not persistent in Vercel production"):
            get_storage_provider()

    local_settings = Settings(STORAGE_BACKEND="local_private")
    with patch("app.core.storage.get_settings", return_value=local_settings):
        assert isinstance(get_storage_provider(), LocalPrivateStorage)


def test_vercel_fastapi_health_endpoint():
    client = TestClient(fastapi_app)
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["service"] == "PHARMIQ API"
    assert body["status"] == "healthy"
    assert body["database_connected"] is True
    assert body["database_configured"] is True
    assert body["storage_configured"] is True
    assert "storage_backend" in body
    assert body["ocr_provider"] == "tesseract_ocr"
    assert "ocr_configured" in body

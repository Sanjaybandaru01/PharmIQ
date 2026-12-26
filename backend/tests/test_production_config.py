"""Tests for cloud/production deployment configuration helpers."""

from unittest.mock import MagicMock, patch

from app.core.config import Settings
from app.core.storage import LocalPrivateStorage, ObjectStorageProvider, S3PrivateStorage, get_storage_provider


def test_database_url_normalization_and_cors_trailing_slash():
    s1 = Settings(
        DATABASE_URL="postgres://user:pass@db.example.com:5432/pharmiq",
        CORS_ORIGINS="https://pharmiq.vercel.app/, http://localhost:3000 ",
    )
    assert s1.sqlalchemy_database_url == "postgresql+psycopg://user:pass@db.example.com:5432/pharmiq"
    assert s1.is_postgres is True
    assert s1.cors_origins_list == ["https://pharmiq.vercel.app", "http://localhost:3000"]

    s2 = Settings(DATABASE_URL="postgresql://user:pass@db.example.com:5432/pharmiq")
    assert s2.sqlalchemy_database_url == "postgresql+psycopg://user:pass@db.example.com:5432/pharmiq"

    s3 = Settings(DATABASE_URL="sqlite:///./pharmiq_local.db")
    assert s3.sqlalchemy_database_url == "sqlite:///./pharmiq_local.db"
    assert s3.is_postgres is False


def test_storage_provider_selects_s3_and_preserves_private_signed_urls():
    key = ObjectStorageProvider.validate_and_build_key("prescriptions", "user-1", "rx.png", b"pngbytes")
    assert key.startswith("prescriptions/user-1/") and key.endswith(".png")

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

    local_settings = Settings(STORAGE_BACKEND="local_private")
    with patch("app.core.storage.get_settings", return_value=local_settings):
        assert isinstance(get_storage_provider(), LocalPrivateStorage)

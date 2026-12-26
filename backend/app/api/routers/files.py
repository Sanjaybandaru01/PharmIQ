"""Protected signed-URL file access for prescriptions and pharmacy licences."""

import mimetypes

from fastapi import APIRouter, HTTPException, Query, Response, status

from app.core.security import verify_signed_file_token
from app.core.storage import get_storage_provider

router = APIRouter(prefix="/files", tags=["Protected Files"])


@router.get("/access")
def access_protected_file(
    key: str = Query(...),
    uid: str = Query(...),
    exp: int = Query(...),
    sig: str = Query(...),
):
    """Serve private files only with valid, unexpired HMAC signature."""
    if not verify_signed_file_token(key, uid, exp, sig):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "INVALID_OR_EXPIRED_URL", "message": "Signed file access URL is invalid or expired."},
        )
    storage = get_storage_provider()
    try:
        data = storage.read_bytes(key)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail={"code": "FILE_NOT_FOUND", "message": "File not found."})

    media_type, _ = mimetypes.guess_type(key)
    return Response(content=data, media_type=media_type or "application/octet-stream")

"""Authentication endpoints: register, login, refresh, logout, OTP, password reset."""

from datetime import datetime, timedelta, timezone
import hmac
import secrets

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
import jwt
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.cache import invalidate_admin_status_cache, public_reference_cache
from app.core.config import get_settings
from app.core.deps import get_client_ip, get_current_user
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_refresh_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.db.session import get_db
from app.models.enums import AccountStatus, NotificationType, UserRole
from app.models.user import OTPVerification, PatientProfile, RefreshToken, User, UserConsent
from app.schemas.auth import (
    AdminSetupRequest,
    ForgotPasswordRequest,
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
    TokenResponse,
    UserSummary,
    VerifyOTPRequest,
)
from app.services.audit import record_audit_log
from app.services.notifications import create_notification

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _issue_session_tokens(db: Session, user: User) -> tuple[str, str, int]:
    settings = get_settings()
    access_token = create_access_token(subject=user.id, role=user.role.value)
    refresh_token, jti, expires_at = create_refresh_token(subject=user.id, role=user.role.value)
    db.add(
        RefreshToken(
            user_id=user.id,
            token_jti=jti,
            token_hash=hash_token(refresh_token),
            expires_at=expires_at,
        )
    )
    return access_token, refresh_token, settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    """Register a PATIENT or PHARMACY_OWNER account.

    ADMIN accounts cannot be self-registered.
    """
    if payload.role == UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ADMIN_SELF_REGISTER_FORBIDDEN", "message": "Administrator accounts cannot be self-registered."},
        )
    if not payload.consent_accepted:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "CONSENT_REQUIRED", "message": "You must accept the Terms of Service and Privacy Policy."},
        )

    existing = (
        db.query(User)
        .filter(or_(User.email == payload.email.lower(), User.mobile_number == payload.mobile_number.strip()))
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "ACCOUNT_EXISTS", "message": "An account with this email or mobile number already exists."},
        )

    user = User(
        full_name=payload.full_name.strip(),
        email=payload.email.lower(),
        mobile_number=payload.mobile_number.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        status=AccountStatus.ACTIVE,
        is_email_verified=False,
        is_mobile_verified=False,
    )
    db.add(user)
    db.flush()

    if user.role == UserRole.PATIENT:
        db.add(
            PatientProfile(
                user_id=user.id,
                default_city=payload.default_city or "Bengaluru",
                saved_addresses=[],
                saved_pharmacy_ids=[],
                recent_searches=[],
            )
        )

    ip = get_client_ip(request)
    for consent_type in ("TERMS_OF_SERVICE", "PRIVACY_POLICY"):
        db.add(
            UserConsent(
                user_id=user.id,
                consent_type=consent_type,
                consent_version="1.0",
                granted=True,
                ip_address=ip,
            )
        )

    otp_code = f"{secrets.randbelow(900000) + 100000}"
    db.add(
        OTPVerification(
            user_id=user.id,
            target=user.mobile_number,
            purpose="REGISTER",
            code_hash=hash_token(otp_code),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
        )
    )
    create_notification(
        db,
        user_id=user.id,
        notification_type=NotificationType.OTP,
        title="Verify your PHARMIQ mobile number",
        message=f"Your PHARMIQ verification code is {otp_code} (valid for 15 minutes).",
        external_recipient=user.mobile_number,
        send_sms=True,
    )

    access_token, refresh_token, expires_in = _issue_session_tokens(db, user)
    record_audit_log(
        db,
        action="USER_REGISTERED",
        resource_type="User",
        resource_id=user.id,
        actor=user,
        ip_address=ip,
        details={"role": user.role.value},
    )
    db.commit()
    db.refresh(user)

    settings = get_settings()
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=expires_in,
        user=UserSummary.model_validate(user),
        demo_otp_hint=otp_code if settings.ENVIRONMENT == "development" else None,
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    """Authenticate by email or mobile number and password."""
    ident = payload.identifier.strip().lower()
    user = (
        db.query(User)
        .filter(
            User.deleted_at.is_(None),
            or_(User.email == ident, User.mobile_number == payload.identifier.strip()),
        )
        .first()
    )
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email/mobile or password."},
        )
    if user.status in (AccountStatus.SUSPENDED, AccountStatus.DELETED):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ACCOUNT_INACTIVE", "message": f"Account is {user.status.value}."},
        )

    user.last_login_at = datetime.now(timezone.utc)
    access_token, refresh_token, expires_in = _issue_session_tokens(db, user)
    record_audit_log(
        db,
        action="USER_LOGIN",
        resource_type="User",
        resource_id=user.id,
        actor=user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(user)
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=expires_in,
        user=UserSummary.model_validate(user),
    )


@router.post("/refresh", response_model=TokenResponse)
def refresh_tokens(payload: RefreshRequest, db: Session = Depends(get_db)):
    """Rotate refresh token and issue a fresh access token."""
    try:
        decoded = decode_refresh_token(payload.refresh_token)
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_REFRESH_TOKEN", "message": "Refresh token is invalid or expired."},
        )

    jti = decoded.get("jti")
    record = db.query(RefreshToken).filter(RefreshToken.token_jti == jti).first()
    if (
        not record
        or record.revoked_at is not None
        or record.token_hash != hash_token(payload.refresh_token)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "REVOKED_REFRESH_TOKEN", "message": "Refresh token has been revoked."},
        )

    exp_at = record.expires_at
    if exp_at.tzinfo is None:
        exp_at = exp_at.replace(tzinfo=timezone.utc)
    if exp_at < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "EXPIRED_REFRESH_TOKEN", "message": "Refresh token has expired."},
        )

    user = db.get(User, record.user_id)
    if not user or user.deleted_at is not None or user.status == AccountStatus.SUSPENDED:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail={"code": "USER_INACTIVE", "message": "User inactive."})

    # Rotate token
    record.revoked_at = datetime.now(timezone.utc)
    access_token, new_refresh, expires_in = _issue_session_tokens(db, user)
    db.commit()
    return TokenResponse(
        access_token=access_token,
        refresh_token=new_refresh,
        expires_in=expires_in,
        user=UserSummary.model_validate(user),
    )


@router.post("/logout")
def logout(
    payload: RefreshRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Revoke active refresh tokens for this user."""
    now = datetime.now(timezone.utc)
    if payload and payload.refresh_token:
        token_hash = hash_token(payload.refresh_token)
        tokens = db.query(RefreshToken).filter(
            RefreshToken.user_id == current_user.id,
            RefreshToken.token_hash == token_hash,
            RefreshToken.revoked_at.is_(None),
        ).all()
    else:
        tokens = db.query(RefreshToken).filter(
            RefreshToken.user_id == current_user.id,
            RefreshToken.revoked_at.is_(None),
        ).all()
    for t in tokens:
        t.revoked_at = now
    record_audit_log(db, action="USER_LOGOUT", resource_type="User", resource_id=current_user.id, actor=current_user)
    db.commit()
    return {"message": "Logged out successfully."}


@router.post("/verify-otp")
def verify_otp(payload: VerifyOTPRequest, db: Session = Depends(get_db)):
    """Verify an OTP code sent to email or mobile."""
    otp = (
        db.query(OTPVerification)
        .filter(
            OTPVerification.target == payload.target.strip(),
            OTPVerification.purpose == payload.purpose,
            OTPVerification.consumed_at.is_(None),
        )
        .order_by(OTPVerification.created_at.desc())
        .first()
    )
    if not otp:
        raise HTTPException(status_code=404, detail={"code": "OTP_NOT_FOUND", "message": "No active OTP found."})

    exp = otp.expires_at if otp.expires_at.tzinfo else otp.expires_at.replace(tzinfo=timezone.utc)
    if exp < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail={"code": "OTP_EXPIRED", "message": "OTP has expired."})

    otp.attempts += 1
    if otp.code_hash != hash_token(payload.otp_code.strip()):
        db.commit()
        raise HTTPException(status_code=400, detail={"code": "INVALID_OTP", "message": "Incorrect verification code."})

    otp.consumed_at = datetime.now(timezone.utc)
    if otp.user_id:
        user = db.get(User, otp.user_id)
        if user:
            if "@" in otp.target:
                user.is_email_verified = True
            else:
                user.is_mobile_verified = True
    db.commit()
    return {"verified": True, "message": "Verification successful."}


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    """Generate a password reset OTP."""
    ident = payload.target.strip().lower()
    user = db.query(User).filter(or_(User.email == ident, User.mobile_number == payload.target.strip())).first()
    demo_hint = None
    if user:
        code = f"{secrets.randbelow(900000) + 100000}"
        db.add(
            OTPVerification(
                user_id=user.id,
                target=user.email,
                purpose="PASSWORD_RESET",
                code_hash=hash_token(code),
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            )
        )
        db.commit()
        if get_settings().ENVIRONMENT == "development":
            demo_hint = code
    return {"message": "If an account exists, a reset code has been dispatched.", "demo_otp_hint": demo_hint}


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    """Complete password reset using a valid OTP."""
    otp = (
        db.query(OTPVerification)
        .filter(
            OTPVerification.target == payload.target.strip().lower(),
            OTPVerification.purpose == "PASSWORD_RESET",
            OTPVerification.consumed_at.is_(None),
        )
        .order_by(OTPVerification.created_at.desc())
        .first()
    )
    if not otp or otp.code_hash != hash_token(payload.otp_code.strip()):
        raise HTTPException(status_code=400, detail={"code": "INVALID_OTP", "message": "Invalid or expired reset code."})

    user = db.get(User, otp.user_id)
    if not user:
        raise HTTPException(status_code=404, detail={"code": "USER_NOT_FOUND", "message": "User not found."})

    otp.consumed_at = datetime.now(timezone.utc)
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"message": "Password reset successfully."}


@router.get("/system-status")
def system_status(db: Session = Depends(get_db)):
    """Report whether an initial platform administrator has been configured."""
    settings = get_settings()
    if settings.ENVIRONMENT == "production":
        cached = public_reference_cache.get("system:has_admin")
        if cached is True:
            return {"has_admin": True, "setup_enabled": False}

    admin_exists = (
        db.query(User.id)
        .filter(User.role == UserRole.ADMIN, User.deleted_at.is_(None))
        .first()
        is not None
    )
    if admin_exists and settings.ENVIRONMENT == "production":
        public_reference_cache.set("system:has_admin", True, ttl_seconds=60)
    setup_enabled = (not admin_exists) and bool((settings.ADMIN_SETUP_TOKEN or "").strip())
    return {"has_admin": admin_exists, "setup_enabled": setup_enabled}


@router.post("/setup-admin", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def setup_initial_admin(
    payload: AdminSetupRequest,
    request: Request,
    x_admin_setup_token: str | None = Header(default=None, alias="X-Admin-Setup-Token"),
    db: Session = Depends(get_db),
):
    """One-time setup to create the initial platform Admin using server-side ADMIN_SETUP_TOKEN."""
    existing_admin = (
        db.query(User.id)
        .filter(User.role == UserRole.ADMIN, User.deleted_at.is_(None))
        .first()
    )
    if existing_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "ADMIN_ALREADY_INITIALIZED",
                "message": "Initial administrator is already configured. Setup endpoint permanently disabled.",
            },
        )

    settings = get_settings()
    configured_token = (settings.ADMIN_SETUP_TOKEN or "").strip()
    if not configured_token:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "ADMIN_SETUP_DISABLED",
                "message": "Initial administrator setup is disabled until ADMIN_SETUP_TOKEN is configured on the server.",
            },
        )

    provided_token = (x_admin_setup_token or "").strip()
    if not provided_token or not hmac.compare_digest(provided_token, configured_token):
        record_audit_log(
            db,
            action="INITIAL_ADMIN_SETUP_DENIED",
            resource_type="User",
            resource_id=None,
            actor=None,
            ip_address=get_client_ip(request),
            details={"reason": "Invalid or missing X-Admin-Setup-Token"},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "INVALID_ADMIN_SETUP_TOKEN",
                "message": "Invalid or missing Admin setup token.",
            },
        )

    email_norm = payload.email.lower().strip()
    mobile_norm = payload.mobile_number.strip()
    if db.query(User).filter(or_(User.email == email_norm, User.mobile_number == mobile_norm)).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "DUPLICATE_ACCOUNT", "message": "Email or mobile number is already registered."},
        )

    admin_user = User(
        full_name=payload.full_name.strip(),
        email=email_norm,
        mobile_number=mobile_norm,
        password_hash=hash_password(payload.password),
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        is_email_verified=True,
        is_mobile_verified=True,
    )
    db.add(admin_user)
    db.flush()
    access_token, refresh_token, expires_in = _issue_session_tokens(db, admin_user)
    record_audit_log(
        db,
        action="INITIAL_ADMIN_CREATED",
        resource_type="User",
        resource_id=admin_user.id,
        actor=admin_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(admin_user)
    invalidate_admin_status_cache()
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=expires_in,
        user=UserSummary.model_validate(admin_user),
    )

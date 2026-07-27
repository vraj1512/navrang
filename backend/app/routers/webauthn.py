"""
WebAuthn (Biometric Authentication) API Routes

Implements FIDO2/WebAuthn registration and authentication flows.
Supports biometric login (Face ID, Touch ID, Windows Hello, etc.)
"""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from datetime import timedelta
import logging
import secrets
import base64

from webauthn import (
    generate_registration_options,
    verify_registration_response,
    generate_authentication_options,
    verify_authentication_response
)
from webauthn.helpers.structs import (
    PublicKeyCredentialDescriptor,
    AuthenticatorSelectionCriteria,
    # Note: Enums below are kept for documentation only
    # The webauthn library v2.x requires string literals, not enum objects
    UserVerificationRequirement,
    ResidentKeyRequirement,
    AuthenticatorAttachment,
    AttestationConveyancePreference
)
from webauthn.helpers.cose import COSEAlgorithmIdentifier
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url

from app import database
from app.models.user import User, LoginResponse
from app.models.webauthn import (
    UserCredential,
    UserCredentialResponse,
    RegistrationVerification,
    AuthenticationVerification
)
from app.utils.security import create_access_token
from app.utils.audit import create_audit_log
from app.permissions import assigned_permissions_for_user, effective_permissions_for_user, is_time_within_login_window
from app.utils.datetime_utils import get_ist_now_isoformat
from app.dependencies import get_current_user
from app.config import Config

from slowapi import Limiter
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address)

router = APIRouter()

# Get config values
RP_ID = Config.WEBAUTHN_RP_ID
RP_NAME = Config.WEBAUTHN_RP_NAME
ORIGIN = Config.WEBAUTHN_ORIGIN
ACCESS_TOKEN_EXPIRE_MINUTES = Config.ACCESS_TOKEN_EXPIRE_MINUTES
ENVIRONMENT = Config.ENVIRONMENT


# ============================================================================
# CUSTOM SERIALIZATION HELPERS
# ============================================================================

def serialize_registration_options(options):
    """
    Manually serialize registration options to ensure compatibility with
    @simplewebauthn/browser v10.0.0

    This custom serializer ensures proper base64url encoding and field structure
    that matches what SimpleWebAuthn expects on the frontend.
    """
    result = {
        "rp": {
            "name": options.rp.name,
            "id": options.rp.id
        },
        "user": {
            "id": bytes_to_base64url(options.user.id),
            "name": options.user.name,
            "displayName": options.user.display_name
        },
        "challenge": bytes_to_base64url(options.challenge),
        "pubKeyCredParams": [
            {
                "type": "public-key",
                "alg": param.alg
            }
            for param in options.pub_key_cred_params
        ],
        "timeout": options.timeout,
        "excludeCredentials": [
            {
                "id": bytes_to_base64url(cred.id),
                "type": "public-key",  # CRITICAL: Explicitly set type instead of reading from cred.type
                "transports": cred.transports if cred.transports else []
            }
            for cred in options.exclude_credentials
        ] if options.exclude_credentials else [],
        "attestation": options.attestation if options.attestation else "none"
    }

    # Build authenticatorSelection only with non-null values to avoid JSON null issues
    if options.authenticator_selection:
        auth_sel = {}

        # Only include authenticatorAttachment if it has a valid value
        if options.authenticator_selection.authenticator_attachment:
            auth_sel["authenticatorAttachment"] = options.authenticator_selection.authenticator_attachment

        # Always include residentKey with a default
        auth_sel["residentKey"] = options.authenticator_selection.resident_key if options.authenticator_selection.resident_key else "preferred"

        # Always include requireResidentKey as boolean
        auth_sel["requireResidentKey"] = bool(options.authenticator_selection.require_resident_key) if hasattr(options.authenticator_selection, 'require_resident_key') else False

        # Always include userVerification with a default
        auth_sel["userVerification"] = options.authenticator_selection.user_verification if options.authenticator_selection.user_verification else "preferred"

        result["authenticatorSelection"] = auth_sel
    else:
        # Provide sensible defaults if no authenticator selection provided
        result["authenticatorSelection"] = {
            "residentKey": "preferred",
            "requireResidentKey": False,
            "userVerification": "preferred"
        }

    return result


def serialize_authentication_options(options):
    """
    Manually serialize authentication options to ensure compatibility with
    @simplewebauthn/browser v10.0.0

    This custom serializer ensures proper base64url encoding and field structure
    that matches what SimpleWebAuthn expects on the frontend.
    """
    return {
        "challenge": bytes_to_base64url(options.challenge),
        "timeout": options.timeout,
        "rpId": options.rp_id,
        "allowCredentials": [
            {
                "id": bytes_to_base64url(cred.id),
                "type": "public-key",  # CRITICAL: Explicitly set type instead of reading from cred.type
                "transports": cred.transports if cred.transports else []
            }
            for cred in options.allow_credentials
        ] if options.allow_credentials else [],
        "userVerification": options.user_verification if options.user_verification else "preferred"
    }


# ============================================================================
# REGISTRATION FLOW
# ============================================================================

@router.post("/auth/webauthn/register/options")
@limiter.limit("10/minute")
async def register_options(
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """
    Generate WebAuthn registration options for biometric enrollment

    Returns PublicKeyCredentialCreationOptions for navigator.credentials.create()
    """
    try:
        user_id = current_user["id"]
        username = current_user["username"]

        # Generate registration options
        options = generate_registration_options(
            rp_id=RP_ID,
            rp_name=RP_NAME,
            user_id=user_id.encode('utf-8'),
            user_name=username,
            user_display_name=current_user.get("full_name", username),
            # Supported algorithms (ES256, RS256)
            supported_pub_key_algs=[
                COSEAlgorithmIdentifier.ECDSA_SHA_256,
                COSEAlgorithmIdentifier.RSASSA_PKCS1_v1_5_SHA_256
            ],
            # Authenticator selection criteria - use string literals, not enums
            authenticator_selection=AuthenticatorSelectionCriteria(
                authenticator_attachment="platform",  # Prefer platform authenticators (Touch ID, Face ID, Windows Hello)
                resident_key="required",  # REQUIRED: must be discoverable for auto-auth
                user_verification="required"  # REQUIRED: must verify device lock
            ),
            timeout=60000,  # 60 seconds
            attestation="none"  # No attestation required for privacy
        )

        # Save challenge to database with TTL
        # CRITICAL: Use base64url encoding to match what we send to frontend
        challenge_b64url = bytes_to_base64url(options.challenge)
        saved = await database.save_challenge(
            challenge=challenge_b64url,
            user_id=user_id,
            challenge_type="registration"
        )

        if not saved:
            raise HTTPException(
                status_code=500,
                detail="Failed to save registration challenge"
            )

        # AUDIT LOG
        await create_audit_log(
            action="webauthn_registration_started",
            resource_type="authentication",
            user=current_user,
            details={"username": username}
        )

        # Return options as JSON (custom serializer for SimpleWebAuthn compatibility)
        return serialize_registration_options(options)

    except Exception as e:
        logging.error(f"WebAuthn registration options error: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate registration options: {str(e)}"
        )


@router.post("/auth/webauthn/register/complete")
@limiter.limit("10/minute")
async def register_complete(
    request: Request,
    verification: RegistrationVerification,
    current_user: dict = Depends(get_current_user)
):
    """
    Complete WebAuthn registration and save credential

    Verifies the attestation response and saves the credential to the database
    """
    try:
        user_id = current_user["id"]
        username = current_user["username"]

        # Retrieve and consume challenge
        challenge_doc = await database.get_challenge(verification.challenge)

        if not challenge_doc:
            raise HTTPException(
                status_code=400,
                detail="Invalid or expired challenge"
            )

        if challenge_doc.get("user_id") != user_id:
            raise HTTPException(
                status_code=403,
                detail="Challenge does not belong to this user"
            )

        if challenge_doc.get("challenge_type") != "registration":
            raise HTTPException(
                status_code=400,
                detail="Invalid challenge type"
            )

        # Decode challenge (base64url format from frontend)
        challenge_bytes = base64url_to_bytes(verification.challenge)

        # Verify registration response
        verification_result = verify_registration_response(
            credential=verification.credential,
            expected_challenge=challenge_bytes,
            expected_origin=ORIGIN,
            expected_rp_id=RP_ID
        )

        # Create credential document
        # CRITICAL: Use base64url encoding for credential_id to ensure URL safety and consistency
        credential_id_b64url = bytes_to_base64url(verification_result.credential_id)
        # Public key can use standard base64 (not used in URLs or comparisons)
        public_key_b64 = base64.b64encode(verification_result.credential_public_key).decode('utf-8')

        credential = UserCredential(
            user_id=user_id,
            credential_id=credential_id_b64url,
            public_key=public_key_b64,
            sign_count=verification_result.sign_count,
            aaguid=str(verification_result.aaguid) if verification_result.aaguid else None,
            device_name=verification.device_name or "Unknown Device"
        )

        # Check if credential already exists
        existing = await database.db.webauthn_credentials.find_one({
            "credential_id": credential_id_b64url
        })

        if existing:
            raise HTTPException(
                status_code=400,
                detail="This credential is already registered"
            )

        # Save credential to database
        credential_dict = credential.model_dump()
        await database.db.webauthn_credentials.insert_one(credential_dict)
        logging.info(f"WebAuthn registration: Saved credential {credential_id_b64url[:16]}... to webauthn_credentials collection")

        # Update user document
        update_result = await database.db.users.update_one(
            {"id": user_id},
            {
                "$set": {"biometric_enabled": True},
                "$addToSet": {"webauthn_credentials": credential_id_b64url}
            }
        )
        logging.info(f"WebAuthn registration: Updated user {username} (matched={update_result.matched_count}, modified={update_result.modified_count})")

        # Verify the update worked
        updated_user = await database.db.users.find_one({"id": user_id})
        logging.info(f"WebAuthn registration: User {username} now has biometric_enabled={updated_user.get('biometric_enabled')}, credentials={updated_user.get('webauthn_credentials', [])}")

        # AUDIT LOG
        await create_audit_log(
            action="webauthn_registration_completed",
            resource_type="authentication",
            user=current_user,
            details={
                "credential_id": credential_id_b64url[:16] + "...",  # Log truncated for security
                "device_name": credential.device_name
            }
        )

        return {
            "success": True,
            "message": "Biometric authentication registered successfully",
            "credential_id": credential_id_b64url,
            "device_name": credential.device_name
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"WebAuthn registration completion error: {e}")
        raise HTTPException(
            status_code=400,
            detail=f"Failed to complete registration: {str(e)}"
        )


# ============================================================================
# AUTHENTICATION FLOW
# ============================================================================

@router.post("/auth/webauthn/login/options")
@limiter.limit("20/minute")
async def login_options(request: Request, body: dict):
    """
    Generate WebAuthn authentication options for biometric login

    Returns PublicKeyCredentialRequestOptions for navigator.credentials.get()

    SECURITY: Always generates a challenge to prevent user enumeration.
    Returns identical response structure whether user exists or not.
    """
    try:
        username = body.get("username")

        # Discoverable credential flow (no username needed — device finds credential)
        if not username:
            options = generate_authentication_options(
                rp_id=RP_ID,
                timeout=60000,
                allow_credentials=[],       # empty = OS finds credential itself
                user_verification="required"
            )
            challenge_b64url = bytes_to_base64url(options.challenge)
            await database.save_challenge(
                challenge=challenge_b64url,
                user_id="discoverable",     # marker for discoverable flow
                challenge_type="authentication"
            )
            return serialize_authentication_options(options)

        # Find user by username
        user = await database.db.users.find_one({"username": username})

        # SECURITY: Generate a fake challenge for non-existent users to prevent enumeration
        # This ensures timing and response structure are identical for both cases
        if not user:
            logging.warning(f"WebAuthn login attempt for non-existent user: '{username}'")
            # Generate a valid-looking challenge with no credentials
            # This prevents timing attacks that could reveal user existence
            fake_options = generate_authentication_options(
                rp_id=RP_ID,
                timeout=60000,
                allow_credentials=[],  # Empty list - no credentials for this "user"
                user_verification="preferred"
            )

            # Save the fake challenge (it will never be used, but keeps timing consistent)
            challenge_b64url = bytes_to_base64url(fake_options.challenge)
            await database.save_challenge(
                challenge=challenge_b64url,
                user_id="fake_user_" + secrets.token_hex(16),  # Fake user ID
                challenge_type="authentication"
            )

            # Return valid options with empty allowCredentials
            # Frontend will receive this but authentication will fail at verify stage
            return serialize_authentication_options(fake_options)

        # SECURITY: Check if user is deleted - return same response as non-existent user
        if user.get("deleted_at") is not None:
            logging.warning(f"WebAuthn login attempt for deleted user: '{username}'")
            # Generate fake response to prevent enumeration
            fake_options = generate_authentication_options(
                rp_id=RP_ID,
                timeout=60000,
                allow_credentials=[],
                user_verification="preferred"
            )
            challenge_b64url = bytes_to_base64url(fake_options.challenge)
            await database.save_challenge(
                challenge=challenge_b64url,
                user_id="fake_user_" + secrets.token_hex(16),
                challenge_type="authentication"
            )
            return serialize_authentication_options(fake_options)

        # SECURITY: Check if user is active - return same response as above
        if user.get("is_active") == False:
            logging.warning(f"WebAuthn login attempt for inactive user: '{username}'")
            fake_options = generate_authentication_options(
                rp_id=RP_ID,
                timeout=60000,
                allow_credentials=[],
                user_verification="preferred"
            )
            challenge_b64url = bytes_to_base64url(fake_options.challenge)
            await database.save_challenge(
                challenge=challenge_b64url,
                user_id="fake_user_" + secrets.token_hex(16),
                challenge_type="authentication"
            )
            return serialize_authentication_options(fake_options)

        # Check if biometric is enabled
        biometric_enabled = user.get("biometric_enabled")
        logging.info(f"WebAuthn login attempt for '{username}': biometric_enabled={biometric_enabled}, webauthn_credentials={user.get('webauthn_credentials', [])}")

        # SECURITY: If biometric not enabled, return empty allowCredentials (same as above)
        if not biometric_enabled:
            logging.warning(f"WebAuthn login attempt for user without biometric: '{username}'")
            fake_options = generate_authentication_options(
                rp_id=RP_ID,
                timeout=60000,
                allow_credentials=[],
                user_verification="preferred"
            )
            challenge_b64url = bytes_to_base64url(fake_options.challenge)
            await database.save_challenge(
                challenge=challenge_b64url,
                user_id="fake_user_" + secrets.token_hex(16),
                challenge_type="authentication"
            )
            return serialize_authentication_options(fake_options)

        user_id = user["id"]

        # Get user's registered credentials
        credentials = await database.db.webauthn_credentials.find({
            "user_id": user_id
        }).to_list(length=None)

        logging.info(f"WebAuthn login: Found {len(credentials)} credentials for user '{username}' (user_id={user_id})")

        # SECURITY: No credentials found - return empty allowCredentials (prevents enumeration)
        if not credentials:
            logging.warning(f"WebAuthn login attempt for user with no credentials: '{username}' (user_id={user_id})")
            fake_options = generate_authentication_options(
                rp_id=RP_ID,
                timeout=60000,
                allow_credentials=[],
                user_verification="preferred"
            )
            challenge_b64url = bytes_to_base64url(fake_options.challenge)
            await database.save_challenge(
                challenge=challenge_b64url,
                user_id="fake_user_" + secrets.token_hex(16),
                challenge_type="authentication"
            )
            return serialize_authentication_options(fake_options)

        # Build allow credentials list
        # CRITICAL: credential_id is now stored as base64url, so use base64url_to_bytes
        allow_credentials = [
            PublicKeyCredentialDescriptor(
                id=base64url_to_bytes(cred["credential_id"])
            )
            for cred in credentials
        ]

        # Generate authentication options
        options = generate_authentication_options(
            rp_id=RP_ID,
            timeout=60000,  # 60 seconds
            allow_credentials=allow_credentials,
            user_verification="preferred"  # Use string literal, not enum
        )

        # Save challenge to database
        # CRITICAL: Use base64url encoding to match what we send to frontend
        challenge_b64url = bytes_to_base64url(options.challenge)
        saved = await database.save_challenge(
            challenge=challenge_b64url,
            user_id=user_id,
            challenge_type="authentication"
        )

        if not saved:
            raise HTTPException(
                status_code=500,
                detail="Failed to save authentication challenge"
            )

        # AUDIT LOG
        client_ip = request.client.host if request.client else "unknown"
        await create_audit_log(
            action="webauthn_login_started",
            resource_type="authentication",
            user=user,
            details={"username": username},
            ip_address=client_ip
        )

        # Return options as JSON (custom serializer for SimpleWebAuthn compatibility)
        return serialize_authentication_options(options)

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"WebAuthn login options error: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate login options: {str(e)}"
        )


@router.post("/auth/webauthn/login/complete", response_model=LoginResponse)
@limiter.limit("20/minute")
async def login_complete(
    request: Request,
    response: Response,
    verification: AuthenticationVerification
):
    """
    Complete WebAuthn authentication and issue JWT token

    Verifies the assertion response and returns an access token
    """
    try:
        # Retrieve and consume challenge
        challenge_doc = await database.get_challenge(verification.challenge)

        if not challenge_doc:
            raise HTTPException(
                status_code=400,
                detail="Invalid or expired challenge"
            )

        if challenge_doc.get("challenge_type") != "authentication":
            raise HTTPException(
                status_code=400,
                detail="Invalid challenge type"
            )

        user_id = challenge_doc.get("user_id")

        # Get credential ID from response
        credential_response = verification.credential
        raw_id_b64 = credential_response.get("id") or credential_response.get("rawId")

        if not raw_id_b64:
            raise HTTPException(
                status_code=400,
                detail="Missing credential ID in response"
            )

        # Handle discoverable credential flow (no username was provided)
        if user_id == "discoverable":
            credential_inner_response = credential_response.get("response", {})
            user_handle_b64 = credential_inner_response.get("userHandle")
            if not user_handle_b64:
                logging.warning("Discoverable auth: no userHandle in response")
                raise HTTPException(status_code=401, detail="Authentication failed")
            try:
                user_id = base64url_to_bytes(user_handle_b64).decode('utf-8')
            except Exception as e:
                logging.error(f"Failed to decode userHandle: {e}")
                raise HTTPException(status_code=401, detail="Authentication failed")
            # Find credential by credential_id only (user unknown at this point)
            credential = await database.db.webauthn_credentials.find_one({
                "credential_id": raw_id_b64
            })
            # Security: verify credential belongs to the user from userHandle
            if credential and credential.get("user_id") != user_id:
                logging.error(f"Discoverable auth: credential user_id mismatch")
                raise HTTPException(status_code=401, detail="Authentication failed")
        else:
            # Standard flow — find credential scoped to user
            credential = await database.db.webauthn_credentials.find_one({
                "credential_id": raw_id_b64,
                "user_id": user_id
            })

        if not credential:
            raise HTTPException(
                status_code=401,
                detail="Credential not found"
            )

        # Decode stored public key (standard base64) and challenge (base64url from frontend)
        public_key_bytes = base64.b64decode(credential["public_key"])
        challenge_bytes = base64url_to_bytes(verification.challenge)

        # Verify authentication response
        verification_result = verify_authentication_response(
            credential=credential_response,
            expected_challenge=challenge_bytes,
            expected_origin=ORIGIN,
            expected_rp_id=RP_ID,
            credential_public_key=public_key_bytes,
            credential_current_sign_count=credential["sign_count"]
        )

        # Check sign count (clone detection)
        # NOTE: Platform authenticators (Touch ID, Face ID, Windows Hello) often
        # return sign_count = 0, meaning they don't support the counter feature.
        # We only trigger clone detection if:
        # 1. The stored count is > 0 (authenticator supports counters) AND
        # 2. The new count is LESS than stored (counter went backwards = possible clone)
        # This fixes the "Security anomaly detected" error on first login after registration.
        new_sign_count = verification_result.new_sign_count
        stored_sign_count = credential["sign_count"]

        if stored_sign_count > 0 and new_sign_count < stored_sign_count:
            # Possible cloned authenticator - SECURITY ALERT
            logging.error(
                f"WebAuthn sign count anomaly detected! "
                f"User: {user_id}, Credential: {raw_id_b64[:16]}..., "
                f"Old count: {stored_sign_count}, New count: {new_sign_count}"
            )

            # AUDIT LOG - SECURITY ALERT
            user = await database.db.users.find_one({"id": user_id})
            await create_audit_log(
                action="webauthn_clone_detected",
                resource_type="security",
                user=user,
                details={
                    "credential_id": raw_id_b64[:16] + "...",
                    "old_sign_count": stored_sign_count,
                    "new_sign_count": new_sign_count,
                    "severity": "high"
                }
            )

            raise HTTPException(
                status_code=401,
                detail="Authentication failed: Security anomaly detected"
            )

        # Log if authenticator doesn't support counter (for debugging)
        if stored_sign_count == 0 and new_sign_count == 0:
            logging.info(f"WebAuthn: Authenticator doesn't support sign counter for user {user_id}")

        # Update sign count and last used timestamp
        await database.db.webauthn_credentials.update_one(
            {"credential_id": raw_id_b64},
            {
                "$set": {
                    "sign_count": new_sign_count,
                    "last_used_at": get_ist_now_isoformat()
                }
            }
        )

        # Get user from database
        user = await database.db.users.find_one({"id": user_id})

        if not user:
            raise HTTPException(
                status_code=401,
                detail="User not found"
            )

        # Check if user is soft-deleted
        if user.get("deleted_at") is not None:
            await create_audit_log(
                action="login_failed",
                resource_type="authentication",
                user=user,
                details={"reason": "user_deleted", "method": "webauthn"},
                ip_address=request.client.host if request.client else "unknown"
            )
            raise HTTPException(status_code=401, detail="Incorrect username or password")

        # Check if user account is disabled
        if user.get("is_active") == False:
            await create_audit_log(
                action="login_failed",
                resource_type="authentication",
                user=user,
                details={"reason": "account_disabled", "method": "webauthn"},
                ip_address=request.client.host if request.client else "unknown"
            )
            raise HTTPException(status_code=401, detail="Incorrect username or password")

        # Check login time restrictions (same as password login)
        if user.get("allowed_login_start") and user.get("allowed_login_end"):
            from app.utils.datetime_utils import get_ist_now

            current_ist = get_ist_now()
            current_time_str = current_ist.strftime('%H:%M')

            start_time = user.get("allowed_login_start")
            end_time = user.get("allowed_login_end")

            if not is_time_within_login_window(current_time_str, start_time, end_time):
                raise HTTPException(
                    status_code=403,
                    detail="Login not available at this time."
                )

        # Create access token
        # 🔒 FIX: Include MFA claims for parity with password login. WebAuthn
        # IS phishing-resistant MFA, so mfa_verified=True is correct here.
        token_expires = timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)

        access_token = create_access_token(
            data={
                "sub": user["username"],
                "role": user["role"],
                "allowed_modules": user.get("allowed_modules", []),
                "requires_approval": user.get("requires_approval", True),
                "mfa_verified": True,
                "mfa_required": user.get("mfa_enabled", False)
            },
            expires_delta=token_expires
        )

        # AUDIT LOG - Successful login
        client_ip = request.client.host if request.client else "unknown"
        await create_audit_log(
            action="webauthn_login_success",
            resource_type="authentication",
            user=user,
            details={
                "credential_id": raw_id_b64[:16] + "...",
                "device_name": credential.get("device_name", "Unknown Device")
            },
            ip_address=client_ip
        )

        # Return user data
        assigned_permissions = assigned_permissions_for_user(user)
        user_response = User(
            id=user["id"],
            username=user["username"],
            full_name=user["full_name"],
            role=user["role"],
            allowed_modules=assigned_permissions,
            effective_permissions=effective_permissions_for_user({**user, "allowed_modules": assigned_permissions}),
            permission_profile=user.get("permission_profile"),
            access_version=user.get("access_version", 1),
            permissions_updated_at=user.get("permissions_updated_at"),
            permissions_updated_by=user.get("permissions_updated_by"),
            requires_approval=user.get("requires_approval", True),
            is_active=user.get("is_active", True),
            allowed_login_start=user.get("allowed_login_start"),
            allowed_login_end=user.get("allowed_login_end"),
            biometric_enabled=user.get("biometric_enabled", False),
            webauthn_credentials=user.get("webauthn_credentials", []),
            created_at=user["created_at"],
            deleted_at=user.get("deleted_at")
        )

        # Set httpOnly cookie (same as password login)
        is_production = ENVIRONMENT == 'production'

        cookie_params = {
            "key": "access_token",
            "value": access_token,
            "httponly": True,
            "secure": is_production,
            "samesite": "lax",
            "max_age": int(token_expires.total_seconds()),
            "path": "/",
        }

        if is_production and Config.COOKIE_DOMAIN:
            cookie_params["domain"] = Config.COOKIE_DOMAIN

        response.set_cookie(**cookie_params)

        # Cookie already set above — do NOT return token in body (XSS risk)
        return {
            "message": "Login successful",
            "token_type": "bearer",
            "user": user_response
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"WebAuthn login completion error: {e}")
        raise HTTPException(
            status_code=401,
            detail="Authentication failed"
        )


# ============================================================================
# CREDENTIAL MANAGEMENT
# ============================================================================

@router.get("/auth/webauthn/credentials", response_model=list[UserCredentialResponse])
async def list_credentials(current_user: dict = Depends(get_current_user)):
    """
    List all registered WebAuthn credentials for current user
    """
    try:
        user_id = current_user["id"]

        credentials = await database.db.webauthn_credentials.find({
            "user_id": user_id
        }).to_list(length=None)

        return [
            UserCredentialResponse(
                id=cred["id"],
                user_id=cred["user_id"],
                credential_id=cred["credential_id"],
                device_name=cred.get("device_name"),
                transports=cred.get("transports", []),
                created_at=cred["created_at"],
                last_used_at=cred.get("last_used_at")
            )
            for cred in credentials
        ]

    except Exception as e:
        logging.error(f"Failed to list credentials: {e}")
        raise HTTPException(
            status_code=500,
            detail="Failed to retrieve credentials"
        )


@router.get("/auth/webauthn/users")
@limiter.limit("30/minute")
async def list_biometric_users(request: Request):
    """
    List all users who have biometric authentication enabled.

    This is a PUBLIC endpoint (no authentication required) used by the login page
    to populate the user dropdown for biometric login.

    SECURITY: Only returns username and full_name - no sensitive data.
    """
    try:
        # Find all users with biometric enabled and not deleted
        # Check multiple conditions to be robust:
        # 1. biometric_enabled is True
        # 2. OR user has webauthn_credentials array with items

        users = await database.db.users.find({
            "deleted_at": None,
            "$or": [
                # User has biometric_enabled = True
                {"biometric_enabled": True, "is_active": {"$ne": False}},
                # User has webauthn_credentials with items
                {"webauthn_credentials.0": {"$exists": True}, "is_active": {"$ne": False}}
            ]
        }).to_list(length=None)

        # Log for debugging
        logging.info(f"Biometric users query found {len(users)} users")

        if len(users) == 0:
            # Debug: Check what's in the database
            total_users = await database.db.users.count_documents({"deleted_at": None})
            users_with_creds = await database.db.users.count_documents({
                "deleted_at": None,
                "webauthn_credentials.0": {"$exists": True}
            })
            users_bio_enabled = await database.db.users.count_documents({
                "deleted_at": None,
                "biometric_enabled": True
            })
            users_inactive = await database.db.users.count_documents({
                "deleted_at": None,
                "is_active": False
            })
            logging.info(f"DEBUG: Total={total_users}, with_creds={users_with_creds}, bio_enabled={users_bio_enabled}, inactive={users_inactive}")

        # Return only safe fields
        return [
            {
                "username": user["username"],
                "full_name": user.get("full_name", user["username"])
            }
            for user in users
        ]

    except Exception as e:
        logging.error(f"Failed to list biometric users: {e}")
        raise HTTPException(
            status_code=500,
            detail="Failed to retrieve users"
        )


@router.delete("/auth/webauthn/credentials/{credential_id}")
async def delete_credential(
    credential_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Delete a specific WebAuthn credential

    Accepts either:
    - credential_id (the WebAuthn credential ID, base64url encoded)
    - id (the document ID, UUID format)

    This supports both new and legacy credential formats.
    """
    try:
        user_id = current_user["id"]

        # Try to find credential by credential_id first (standard way)
        credential = await database.db.webauthn_credentials.find_one({
            "credential_id": credential_id,
            "user_id": user_id
        })

        # Fallback: try to find by document id (for legacy credentials)
        if not credential:
            credential = await database.db.webauthn_credentials.find_one({
                "id": credential_id,
                "user_id": user_id
            })

        if not credential:
            logging.warning(f"Credential not found for deletion: {credential_id[:16]}... (user: {user_id})")
            raise HTTPException(
                status_code=404,
                detail="Credential not found"
            )

        # Get the actual credential_id for updating user's list
        actual_credential_id = credential.get("credential_id")

        # Delete the credential
        result = await database.db.webauthn_credentials.delete_one({
            "_id": credential["_id"]
        })

        if result.deleted_count == 0:
            raise HTTPException(
                status_code=404,
                detail="Credential not found"
            )

        # Remove from user's credential list (use actual credential_id)
        if actual_credential_id:
            await database.db.users.update_one(
                {"id": user_id},
                {"$pull": {"webauthn_credentials": actual_credential_id}}
            )

        # Check if user has any remaining credentials
        remaining = await database.db.webauthn_credentials.count_documents({
            "user_id": user_id
        })

        # Disable biometric if no credentials left
        if remaining == 0:
            await database.db.users.update_one(
                {"id": user_id},
                {"$set": {"biometric_enabled": False}}
            )

        # AUDIT LOG
        await create_audit_log(
            action="webauthn_credential_deleted",
            resource_type="authentication",
            user=current_user,
            details={"credential_id": (actual_credential_id or credential_id)[:16] + "..."}
        )

        return {
            "success": True,
            "message": "Credential deleted successfully",
            "biometric_enabled": remaining > 0
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to delete credential: {e}")
        raise HTTPException(
            status_code=500,
            detail="Failed to delete credential"
        )

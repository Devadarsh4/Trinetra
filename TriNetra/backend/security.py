import base64
import hashlib
import hmac
import json
import os
import secrets
import time


TOKEN_SECRET = os.getenv("TRINETRA_SECRET", "change-this-development-secret-before-deployment").encode()
TOKEN_TTL = 60 * 60 * 12


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 180_000)
    return f"{base64.urlsafe_b64encode(salt).decode()}:{base64.urlsafe_b64encode(digest).decode()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt_text, digest_text = stored.split(":", 1)
        salt = base64.urlsafe_b64decode(salt_text)
        return hmac.compare_digest(hash_password(password, salt).split(":", 1)[1], digest_text)
    except (ValueError, TypeError):
        return False


def issue_token(user_id: int) -> str:
    payload = base64.urlsafe_b64encode(
        json.dumps({"sub": user_id, "exp": int(time.time()) + TOKEN_TTL}, separators=(",", ":")).encode()
    ).decode().rstrip("=")
    signature = hmac.new(TOKEN_SECRET, payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{signature}"


def read_token(token: str) -> int | None:
    try:
        payload, signature = token.rsplit(".", 1)
        expected = hmac.new(TOKEN_SECRET, payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected):
            return None
        data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        return int(data["sub"]) if int(data["exp"]) > time.time() else None
    except (ValueError, KeyError, TypeError, json.JSONDecodeError):
        return None


def issue_camera_node_token(train_number: str, ttl_seconds: int = 60 * 60) -> str:
    payload = base64.urlsafe_b64encode(
        json.dumps(
            {"scope": "camera-node", "train": train_number, "exp": int(time.time()) + ttl_seconds},
            separators=(",", ":"),
        ).encode()
    ).decode().rstrip("=")
    signature = hmac.new(TOKEN_SECRET, payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{signature}"


def read_camera_node_token(token: str) -> dict | None:
    try:
        payload, signature = token.rsplit(".", 1)
        expected = hmac.new(TOKEN_SECRET, payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected):
            return None
        data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        if data.get("scope") != "camera-node" or int(data["exp"]) <= time.time():
            return None
        if not isinstance(data.get("train"), str) or not data["train"]:
            return None
        return data
    except (ValueError, KeyError, TypeError, json.JSONDecodeError):
        return None

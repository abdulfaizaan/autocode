import hashlib
import hmac
import json
import logging
import time
from typing import Any

import requests

from app.config import settings
from app.database import SessionLocal
from app.models import WebhookEndpoint, WebhookLog, utcnow
from app.services.event_bus import event_bus

logger = logging.getLogger("autosite.webhooks")


def sign_payload(payload_bytes: bytes, secret: str) -> str:
    digest = hmac.new(secret.encode("utf-8"), payload_bytes, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def verify_signature(payload_bytes: bytes, secret: str, signature_header: str | None) -> bool:
    if not signature_header:
        return False
    expected = sign_payload(payload_bytes, secret)
    provided = signature_header.strip()
    # Support both raw hex digest and `sha256=<hex>` format
    if not provided.startswith("sha256="):
        provided = f"sha256={provided}"
    return hmac.compare_digest(expected, provided)


def _build_auth_headers(
    base_headers: dict[str, str] | None,
    auth_type: str,
    auth_value: str | None,
    body_bytes: bytes,
    secret: str | None,
    event_type: str,
) -> dict[str, str]:
    headers = {"Content-Type": "application/json", "X-Autosite-Event": event_type}
    if base_headers:
        headers.update(base_headers)

    if auth_type == "bearer" and auth_value:
        headers["Authorization"] = f"Bearer {auth_value}"
    elif auth_type == "api_key" and auth_value:
        headers["X-API-Key"] = auth_value
    elif auth_type == "hmac":
        signing_secret = secret or settings.DEFAULT_WEBHOOK_SECRET
        headers["X-Autosite-Signature"] = sign_payload(body_bytes, signing_secret)
    return headers


def send_outbound_webhook(
    *,
    url: str,
    event_type: str,
    payload: dict[str, Any],
    endpoint_id: int | None = None,
    secret: str | None = None,
    headers: dict[str, str] | None = None,
    auth_type: str = "hmac",
    auth_value: str | None = None,
    retry_max: int | None = None,
    emit_event: bool = True,
) -> WebhookLog:
    max_attempts = max(1, min(retry_max or settings.WEBHOOK_MAX_RETRIES, 5))
    envelope = {
        "event": event_type,
        "timestamp": utcnow().isoformat(),
        "data": payload,
    }
    body_bytes = json.dumps(envelope, default=str).encode("utf-8")
    req_headers = _build_auth_headers(headers, auth_type, auth_value, body_bytes, secret, event_type)

    response_status: int | None = None
    response_body: str | None = None
    error_message: str | None = None
    status = "failed"
    attempts = 0

    for attempt in range(1, max_attempts + 1):
        attempts = attempt
        try:
            resp = requests.post(
                url,
                data=body_bytes,
                headers=req_headers,
                timeout=settings.WEBHOOK_TIMEOUT_SECONDS,
            )
            response_status = resp.status_code
            response_body = (resp.text or "")[:2000]
            if 200 <= resp.status_code < 300:
                status = "sent"
                error_message = None
                break
            error_message = f"HTTP {resp.status_code}: {response_body[:200]}"
            status = "retrying" if attempt < max_attempts else "failed"
        except Exception as exc:
            error_message = str(exc)
            status = "retrying" if attempt < max_attempts else "failed"

        if attempt < max_attempts:
            time.sleep(min(0.3 * (2 ** (attempt - 1)), 2.0))

    db = SessionLocal()
    try:
        log = WebhookLog(
            endpoint_id=endpoint_id,
            direction="outbound",
            event_type=event_type,
            target_url=url,
            request_payload=envelope,
            response_status=response_status,
            response_body=response_body,
            signature_valid=None,
            status=status,
            attempts=attempts,
            error_message=error_message,
        )
        db.add(log)
        if endpoint_id:
            ep = db.query(WebhookEndpoint).filter(WebhookEndpoint.id == endpoint_id).first()
            if ep:
                ep.last_triggered_at = utcnow()
        db.commit()
        db.refresh(log)
    finally:
        db.close()

    if emit_event:
        event_bus.publish(
            "webhook.sent",
            {
                "webhook_log_id": log.id,
                "url": url,
                "event_type": event_type,
                "status": status,
                "attempts": attempts,
            },
        )
    return log


def execute_http_action(
    *,
    method: str,
    url: str,
    headers: dict[str, str] | None = None,
    body: dict[str, Any] | None = None,
    auth_type: str = "none",
    auth_value: str | None = None,
    timeout_seconds: float = 10.0,
    retries: int = 2,
) -> dict[str, Any]:
    req_headers = dict(headers or {})
    if auth_type == "bearer" and auth_value:
        req_headers["Authorization"] = f"Bearer {auth_value}"
    elif auth_type == "api_key" and auth_value:
        req_headers["X-API-Key"] = auth_value

    attempts = 0
    last_error: str | None = None
    max_attempts = max(1, min(retries, 5))

    for attempt in range(1, max_attempts + 1):
        attempts = attempt
        try:
            resp = requests.request(
                method=method.upper(),
                url=url,
                headers=req_headers,
                json=body if method.upper() in {"POST", "PUT", "PATCH"} else None,
                timeout=timeout_seconds,
            )
            return {
                "ok": 200 <= resp.status_code < 300,
                "status_code": resp.status_code,
                "response_body": (resp.text or "")[:2000],
                "attempts": attempts,
            }
        except Exception as exc:
            last_error = str(exc)
            if attempt < max_attempts:
                time.sleep(min(0.25 * attempt, 1.5))

    return {
        "ok": False,
        "status_code": None,
        "error": last_error,
        "attempts": attempts,
    }


def dispatch_event_to_outbound_webhooks(event_type: str, payload: dict[str, Any]) -> None:
    """Fan out matching events to active outbound webhook endpoints."""
    db = SessionLocal()
    try:
        endpoints = (
            db.query(WebhookEndpoint)
            .filter(
                WebhookEndpoint.direction == "outbound",
                WebhookEndpoint.is_active.is_(True),
            )
            .all()
        )
        matching = [
            ep
            for ep in endpoints
            if ep.url and ("*" in (ep.events or []) or event_type in (ep.events or []))
        ]
        # Snapshot configs before closing session
        targets = [
            {
                "id": ep.id,
                "url": ep.url,
                "secret": ep.secret,
                "headers": ep.headers or {},
                "auth_type": ep.auth_type,
                "auth_value": ep.auth_value,
                "retry_max": ep.retry_max,
            }
            for ep in matching
        ]
    finally:
        db.close()

    for target in targets:
        send_outbound_webhook(
            url=target["url"],
            event_type=event_type,
            payload=payload,
            endpoint_id=target["id"],
            secret=target["secret"],
            headers=target["headers"],
            auth_type=target["auth_type"],
            auth_value=target["auth_value"],
            retry_max=target["retry_max"],
            emit_event=False,  # avoid recursive webhook.sent storms
        )

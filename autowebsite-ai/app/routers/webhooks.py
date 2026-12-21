import json
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import WebhookEndpoint, WebhookLog, utcnow
from app.schemas import (
    ExternalRestActionRequest,
    OutboundWebhookTestRequest,
    WebhookEndpointCreate,
    WebhookEndpointResponse,
    WebhookEndpointUpdate,
    WebhookLogResponse,
)
from app.services.event_bus import event_bus
from app.services.webhook_service import (
    execute_http_action,
    send_outbound_webhook,
    verify_signature,
)

router = APIRouter(prefix="/webhooks", tags=["External Webhooks & API Actions"])


@router.get("/endpoints", response_model=list[WebhookEndpointResponse])
def list_endpoints(
    direction: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(WebhookEndpoint)
    if direction in {"inbound", "outbound"}:
        query = query.filter(WebhookEndpoint.direction == direction)
    return query.order_by(WebhookEndpoint.created_at.desc()).all()


@router.post("/endpoints", response_model=WebhookEndpointResponse, status_code=201)
def create_endpoint(payload: WebhookEndpointCreate, db: Session = Depends(get_db)):
    if payload.direction == "outbound" and not payload.url:
        raise HTTPException(status_code=422, detail="Outbound webhooks require a target `url`.")

    key = (payload.endpoint_key or "").strip() or f"{payload.direction[:2]}_{uuid.uuid4().hex[:10]}"
    existing = db.query(WebhookEndpoint).filter(WebhookEndpoint.endpoint_key == key).first()
    if existing:
        raise HTTPException(status_code=409, detail="An endpoint with this key already exists.")

    ep = WebhookEndpoint(
        name=payload.name.strip(),
        direction=payload.direction,
        endpoint_key=key,
        url=payload.url.strip() if payload.url else None,
        secret=payload.secret or settings.DEFAULT_WEBHOOK_SECRET,
        events=payload.events,
        headers=payload.headers,
        auth_type=payload.auth_type,
        auth_value=payload.auth_value,
        is_active=payload.is_active,
        retry_max=payload.retry_max,
    )
    db.add(ep)
    db.commit()
    db.refresh(ep)
    return ep


@router.patch("/endpoints/{endpoint_id}", response_model=WebhookEndpointResponse)
def update_endpoint(endpoint_id: int, payload: WebhookEndpointUpdate, db: Session = Depends(get_db)):
    ep = db.query(WebhookEndpoint).filter(WebhookEndpoint.id == endpoint_id).first()
    if not ep:
        raise HTTPException(status_code=404, detail="Webhook endpoint not found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(ep, key, value)
    db.commit()
    db.refresh(ep)
    return ep


@router.delete("/endpoints/{endpoint_id}")
def delete_endpoint(endpoint_id: int, db: Session = Depends(get_db)):
    ep = db.query(WebhookEndpoint).filter(WebhookEndpoint.id == endpoint_id).first()
    if not ep:
        raise HTTPException(status_code=404, detail="Webhook endpoint not found")
    db.delete(ep)
    db.commit()
    return {"status": "deleted", "id": endpoint_id}


@router.post("/inbound/{endpoint_key}")
async def receive_inbound_webhook(
    endpoint_key: str,
    request: Request,
    db: Session = Depends(get_db),
):
    raw_body = await request.body()
    try:
        parsed_payload = json.loads(raw_body.decode("utf-8")) if raw_body else {}
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid JSON payload.")

    ep = (
        db.query(WebhookEndpoint)
        .filter(WebhookEndpoint.endpoint_key == endpoint_key, WebhookEndpoint.direction == "inbound")
        .first()
    )

    secret = ep.secret if ep and ep.secret else settings.DEFAULT_WEBHOOK_SECRET
    signature_header = request.headers.get("X-Autosite-Signature") or request.headers.get("X-Hub-Signature-256")
    signature_valid: bool | None = None

    if ep and ep.auth_type == "hmac":
        signature_valid = verify_signature(raw_body, secret, signature_header)
        if not signature_valid:
            log = WebhookLog(
                endpoint_id=ep.id,
                direction="inbound",
                event_type=parsed_payload.get("event", "webhook.received"),
                request_payload=parsed_payload,
                response_status=401,
                signature_valid=False,
                status="failed",
                attempts=1,
                error_message="Invalid webhook signature.",
            )
            db.add(log)
            db.commit()
            raise HTTPException(status_code=401, detail="Invalid webhook signature.")
    elif signature_header:
        signature_valid = verify_signature(raw_body, secret, signature_header)

    event_type = parsed_payload.get("event") or request.headers.get("X-Autosite-Event") or "webhook.received"

    log = WebhookLog(
        endpoint_id=ep.id if ep else None,
        direction="inbound",
        event_type=event_type,
        target_url=str(request.url),
        request_payload=parsed_payload,
        response_status=200,
        signature_valid=signature_valid,
        status="received",
        attempts=1,
    )
    db.add(log)
    if ep:
        ep.last_triggered_at = utcnow()
    db.commit()
    db.refresh(log)

    event_bus.publish(
        "webhook.received",
        {
            "endpoint_key": endpoint_key,
            "event_type": event_type,
            "data": parsed_payload,
            "webhook_log_id": log.id,
        },
    )
    return {
        "status": "received",
        "log_id": log.id,
        "endpoint_key": endpoint_key,
        "signature_valid": signature_valid,
        "event_type": event_type,
    }


@router.post("/outbound/send", response_model=WebhookLogResponse)
def send_outbound_webhook_api(
    payload: OutboundWebhookTestRequest,
    db: Session = Depends(get_db),
):
    target_url = payload.url
    secret = payload.secret
    headers = {}
    auth_type = payload.auth_type
    auth_value = payload.auth_value
    retry_max = payload.retry_max
    endpoint_id = payload.endpoint_id

    if endpoint_id:
        ep = db.query(WebhookEndpoint).filter(WebhookEndpoint.id == endpoint_id).first()
        if not ep or not ep.url:
            raise HTTPException(status_code=404, detail="Outbound webhook endpoint not found.")
        target_url = ep.url
        secret = ep.secret
        headers = ep.headers or {}
        auth_type = ep.auth_type
        auth_value = ep.auth_value
        retry_max = ep.retry_max

    if not target_url:
        raise HTTPException(status_code=422, detail="Provide either `endpoint_id` or `url`.")

    return send_outbound_webhook(
        url=target_url,
        event_type=payload.event_type,
        payload=payload.payload,
        endpoint_id=endpoint_id,
        secret=secret,
        headers=headers,
        auth_type=auth_type,
        auth_value=auth_value,
        retry_max=retry_max,
    )


@router.post("/actions/http")
def trigger_external_rest_action(payload: ExternalRestActionRequest):
    return execute_http_action(
        method=payload.method,
        url=payload.url,
        headers=payload.headers,
        body=payload.body,
        auth_type=payload.auth_type,
        auth_value=payload.auth_value,
        timeout_seconds=payload.timeout_seconds,
        retries=payload.retries,
    )


@router.get("/logs", response_model=list[WebhookLogResponse])
def list_webhook_logs(
    direction: str | None = Query(default=None),
    endpoint_id: int | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = db.query(WebhookLog)
    if direction in {"inbound", "outbound"}:
        query = query.filter(WebhookLog.direction == direction)
    if endpoint_id is not None:
        query = query.filter(WebhookLog.endpoint_id == endpoint_id)
    return query.order_by(WebhookLog.created_at.desc()).limit(limit).all()

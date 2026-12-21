import logging
import re
import smtplib
import uuid
from email.message import EmailMessage
from typing import Any

import requests

from app.config import settings
from app.database import SessionLocal
from app.models import LeadActivity, MessageLog, MessageTemplate
from app.services.event_bus import event_bus

logger = logging.getLogger("autosite.messaging")

_TEMPLATE_VAR_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}")


def _lookup_path(context: dict[str, Any], path: str) -> Any:
    current: Any = context
    for part in path.split("."):
        if isinstance(current, dict) and part in current:
            current = current[part]
        else:
            return None
    return current


def render_template(text: str | None, variables: dict[str, Any]) -> str:
    if not text:
        return ""

    def replacer(match: re.Match) -> str:
        key = match.group(1)
        val = _lookup_path(variables, key)
        if val is None:
            return match.group(0)
        return str(val)

    return _TEMPLATE_VAR_RE.sub(replacer, text)


def _resolve_template(
    db,
    channel: str,
    template_id: int | None = None,
    template_name: str | None = None,
) -> MessageTemplate | None:
    if template_id is not None:
        return (
            db.query(MessageTemplate)
            .filter(MessageTemplate.id == template_id, MessageTemplate.channel == channel)
            .first()
        )
    if template_name:
        return (
            db.query(MessageTemplate)
            .filter(MessageTemplate.name == template_name, MessageTemplate.channel == channel)
            .first()
        )
    return None


def _log_lead_message_activity(
    db,
    lead_id: int | None,
    channel: str,
    recipient: str,
    status: str,
    subject: str | None = None,
) -> None:
    if not lead_id:
        return
    activity_type = "email_sent" if channel == "email" else "whatsapp_sent"
    detail = f" ({subject})" if subject else ""
    db.add(
        LeadActivity(
            lead_id=lead_id,
            activity_type=activity_type,
            description=f"{channel.capitalize()} to {recipient}{detail} — status: {status}",
            metadata_json={"recipient": recipient, "status": status, "channel": channel},
            created_by="messaging_service",
        )
    )


def get_messaging_status() -> dict[str, Any]:
    email_configured = False
    if settings.EMAIL_PROVIDER == "smtp":
        email_configured = bool(settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD)
    elif settings.EMAIL_PROVIDER == "resend":
        email_configured = bool(settings.RESEND_API_KEY)
    elif settings.EMAIL_PROVIDER == "sendgrid":
        email_configured = bool(settings.SENDGRID_API_KEY)

    whatsapp_configured = False
    if settings.WHATSAPP_PROVIDER == "meta":
        whatsapp_configured = bool(settings.WHATSAPP_TOKEN and settings.WHATSAPP_PHONE_NUMBER_ID)
    elif settings.WHATSAPP_PROVIDER == "twilio":
        whatsapp_configured = bool(
            settings.TWILIO_ACCOUNT_SID
            and settings.TWILIO_AUTH_TOKEN
            and settings.TWILIO_WHATSAPP_FROM
        )

    return {
        "email": {
            "provider": settings.EMAIL_PROVIDER,
            "configured": email_configured,
            "mode": "live" if email_configured else "simulated",
            "from_address": settings.EMAIL_FROM,
        },
        "whatsapp": {
            "provider": settings.WHATSAPP_PROVIDER,
            "configured": whatsapp_configured,
            "mode": "live" if whatsapp_configured else "simulated",
        },
    }


def send_email(
    *,
    to_email: str,
    subject: str | None = None,
    body: str | None = None,
    template_id: int | None = None,
    template_name: str | None = None,
    variables: dict[str, Any] | None = None,
    lead_id: int | None = None,
    workflow_run_id: int | None = None,
    emit_event: bool = True,
) -> MessageLog:
    context = variables or {}
    db = SessionLocal()
    try:
        tpl = _resolve_template(db, "email", template_id=template_id, template_name=template_name)
        final_subject = render_template(subject or (tpl.subject if tpl else "Message from Autosite"), context)
        final_body = render_template(body or (tpl.body if tpl else ""), context)

        if not final_body.strip():
            raise ValueError("Email body cannot be empty (provide `body` or a valid template).")

        provider = settings.EMAIL_PROVIDER
        status = "simulated"
        provider_msg_id: str | None = None
        error_message: str | None = None

        try:
            if provider == "smtp" and settings.SMTP_HOST:
                msg = EmailMessage()
                msg["From"] = settings.EMAIL_FROM
                msg["To"] = to_email
                msg["Subject"] = final_subject
                msg.set_content(final_body)
                with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as server:
                    if settings.SMTP_USE_TLS:
                        server.starttls()
                    if settings.SMTP_USER and settings.SMTP_PASSWORD:
                        server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                    server.send_message(msg)
                status = "sent"
                provider_msg_id = f"smtp-{uuid.uuid4().hex[:12]}"
            elif provider == "resend" and settings.RESEND_API_KEY:
                resp = requests.post(
                    "https://api.resend.com/emails",
                    headers={
                        "Authorization": f"Bearer {settings.RESEND_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "from": settings.EMAIL_FROM,
                        "to": [to_email],
                        "subject": final_subject,
                        "text": final_body,
                    },
                    timeout=10,
                )
                resp.raise_for_status()
                status = "sent"
                provider_msg_id = resp.json().get("id")
            elif provider == "sendgrid" and settings.SENDGRID_API_KEY:
                resp = requests.post(
                    "https://api.sendgrid.com/v3/mail/send",
                    headers={
                        "Authorization": f"Bearer {settings.SENDGRID_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "personalizations": [{"to": [{"email": to_email}]}],
                        "from": {"email": settings.EMAIL_FROM},
                        "subject": final_subject,
                        "content": [{"type": "text/plain", "value": final_body}],
                    },
                    timeout=10,
                )
                resp.raise_for_status()
                status = "sent"
                provider_msg_id = resp.headers.get("X-Message-Id", f"sg-{uuid.uuid4().hex[:12]}")
            else:
                provider = "simulated"
                status = "simulated"
                provider_msg_id = f"sim-email-{uuid.uuid4().hex[:12]}"
                logger.info("[SIMULATED EMAIL] To=%s Subject=%s", to_email, final_subject)
        except Exception as exc:
            status = "failed"
            error_message = str(exc)
            logger.error("Email delivery failed to %s: %s", to_email, exc)

        log = MessageLog(
            channel="email",
            provider=provider,
            recipient=to_email,
            subject=final_subject,
            body=final_body,
            template_id=tpl.id if tpl else None,
            lead_id=lead_id,
            workflow_run_id=workflow_run_id,
            status=status,
            provider_message_id=provider_msg_id,
            error_message=error_message,
            retry_count=0,
        )
        db.add(log)
        _log_lead_message_activity(db, lead_id, "email", to_email, status, subject=final_subject)
        db.commit()
        db.refresh(log)

        if emit_event and status in {"sent", "simulated"}:
            event_bus.publish(
                "email.sent",
                {
                    "message_log_id": log.id,
                    "recipient": to_email,
                    "subject": final_subject,
                    "status": status,
                    "provider": provider,
                    "lead_id": lead_id,
                },
            )
        return log
    finally:
        db.close()


def send_whatsapp(
    *,
    to_phone: str,
    body: str | None = None,
    template_id: int | None = None,
    template_name: str | None = None,
    variables: dict[str, Any] | None = None,
    lead_id: int | None = None,
    workflow_run_id: int | None = None,
    emit_event: bool = True,
) -> MessageLog:
    context = variables or {}
    db = SessionLocal()
    try:
        tpl = _resolve_template(db, "whatsapp", template_id=template_id, template_name=template_name)
        final_body = render_template(body or (tpl.body if tpl else ""), context)

        if not final_body.strip():
            raise ValueError("WhatsApp message body cannot be empty (provide `body` or a valid template).")

        provider = settings.WHATSAPP_PROVIDER
        status = "simulated"
        provider_msg_id: str | None = None
        error_message: str | None = None

        try:
            if provider == "meta" and settings.WHATSAPP_TOKEN and settings.WHATSAPP_PHONE_NUMBER_ID:
                normalized_to = re.sub(r"[^0-9]", "", to_phone)
                url = (
                    f"https://graph.facebook.com/{settings.WHATSAPP_API_VERSION}/"
                    f"{settings.WHATSAPP_PHONE_NUMBER_ID}/messages"
                )
                resp = requests.post(
                    url,
                    headers={
                        "Authorization": f"Bearer {settings.WHATSAPP_TOKEN}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "messaging_product": "whatsapp",
                        "to": normalized_to,
                        "type": "text",
                        "text": {"body": final_body},
                    },
                    timeout=10,
                )
                resp.raise_for_status()
                data = resp.json()
                messages = data.get("messages") or []
                provider_msg_id = messages[0].get("id") if messages else f"wa-{uuid.uuid4().hex[:12]}"
                status = "sent"
            elif (
                provider == "twilio"
                and settings.TWILIO_ACCOUNT_SID
                and settings.TWILIO_AUTH_TOKEN
                and settings.TWILIO_WHATSAPP_FROM
            ):
                to_addr = to_phone if to_phone.startswith("whatsapp:") else f"whatsapp:{to_phone}"
                url = (
                    f"https://api.twilio.com/2010-04-01/Accounts/"
                    f"{settings.TWILIO_ACCOUNT_SID}/Messages.json"
                )
                resp = requests.post(
                    url,
                    auth=(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN),
                    data={
                        "From": settings.TWILIO_WHATSAPP_FROM,
                        "To": to_addr,
                        "Body": final_body,
                    },
                    timeout=10,
                )
                resp.raise_for_status()
                provider_msg_id = resp.json().get("sid")
                status = "sent"
            else:
                provider = "simulated"
                status = "simulated"
                provider_msg_id = f"sim-wa-{uuid.uuid4().hex[:12]}"
                logger.info("[SIMULATED WHATSAPP] To=%s Body=%s", to_phone, final_body[:80])
        except Exception as exc:
            status = "failed"
            error_message = str(exc)
            logger.error("WhatsApp delivery failed to %s: %s", to_phone, exc)

        log = MessageLog(
            channel="whatsapp",
            provider=provider,
            recipient=to_phone,
            subject=None,
            body=final_body,
            template_id=tpl.id if tpl else None,
            lead_id=lead_id,
            workflow_run_id=workflow_run_id,
            status=status,
            provider_message_id=provider_msg_id,
            error_message=error_message,
            retry_count=0,
        )
        db.add(log)
        _log_lead_message_activity(db, lead_id, "whatsapp", to_phone, status)
        db.commit()
        db.refresh(log)

        if emit_event and status in {"sent", "simulated"}:
            event_bus.publish(
                "whatsapp.sent",
                {
                    "message_log_id": log.id,
                    "recipient": to_phone,
                    "status": status,
                    "provider": provider,
                    "lead_id": lead_id,
                },
            )
        return log
    finally:
        db.close()

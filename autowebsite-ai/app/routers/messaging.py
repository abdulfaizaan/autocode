from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import MessageLog, MessageTemplate
from app.schemas import (
    MessageLogResponse,
    SendEmailRequest,
    SendWhatsAppRequest,
    TemplateCreate,
    TemplateResponse,
    TemplateUpdate,
)
from app.services.messaging_service import (
    get_messaging_status,
    send_email,
    send_whatsapp,
)

router = APIRouter(prefix="/messaging", tags=["Messaging (Email & WhatsApp)"])


@router.get("/status")
def messaging_status():
    return get_messaging_status()


@router.get("/templates", response_model=list[TemplateResponse])
def list_templates(
    channel: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(MessageTemplate)
    if channel and channel in {"email", "whatsapp"}:
        query = query.filter(MessageTemplate.channel == channel)
    return query.order_by(MessageTemplate.channel.asc(), MessageTemplate.name.asc()).all()


@router.post("/templates", response_model=TemplateResponse, status_code=201)
def create_template(payload: TemplateCreate, db: Session = Depends(get_db)):
    existing = db.query(MessageTemplate).filter(MessageTemplate.name == payload.name.strip()).first()
    if existing:
        raise HTTPException(status_code=409, detail="A template with this name already exists.")
    tpl = MessageTemplate(
        name=payload.name.strip(),
        channel=payload.channel,
        subject=payload.subject,
        body=payload.body,
        variables=payload.variables,
        is_default=payload.is_default,
    )
    db.add(tpl)
    db.commit()
    db.refresh(tpl)
    return tpl


@router.patch("/templates/{template_id}", response_model=TemplateResponse)
def update_template(template_id: int, payload: TemplateUpdate, db: Session = Depends(get_db)):
    tpl = db.query(MessageTemplate).filter(MessageTemplate.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(tpl, key, value)
    db.commit()
    db.refresh(tpl)
    return tpl


@router.delete("/templates/{template_id}")
def delete_template(template_id: int, db: Session = Depends(get_db)):
    tpl = db.query(MessageTemplate).filter(MessageTemplate.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")
    db.delete(tpl)
    db.commit()
    return {"status": "deleted", "id": template_id}


@router.post("/email/send", response_model=MessageLogResponse)
def api_send_email(payload: SendEmailRequest):
    try:
        return send_email(
            to_email=payload.to_email,
            subject=payload.subject,
            body=payload.body,
            template_id=payload.template_id,
            template_name=payload.template_name,
            variables=payload.variables,
            lead_id=payload.lead_id,
            workflow_run_id=payload.workflow_run_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@router.post("/whatsapp/send", response_model=MessageLogResponse)
def api_send_whatsapp(payload: SendWhatsAppRequest):
    try:
        return send_whatsapp(
            to_phone=payload.to_phone,
            body=payload.body,
            template_id=payload.template_id,
            template_name=payload.template_name,
            variables=payload.variables,
            lead_id=payload.lead_id,
            workflow_run_id=payload.workflow_run_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@router.get("/logs", response_model=list[MessageLogResponse])
def list_message_logs(
    channel: str | None = Query(default=None),
    lead_id: int | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = db.query(MessageLog)
    if channel and channel in {"email", "whatsapp"}:
        query = query.filter(MessageLog.channel == channel)
    if lead_id is not None:
        query = query.filter(MessageLog.lead_id == lead_id)
    return query.order_by(MessageLog.created_at.desc()).limit(limit).all()

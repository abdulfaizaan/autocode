from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Lead, LeadActivity
from app.schemas import (
    LeadActivityCreate,
    LeadActivityResponse,
    LeadCreate,
    LeadListResponse,
    LeadResponse,
    LeadScoreResponse,
    LeadUpdate,
    PublicLeadCreate,
)
from app.services.event_bus import event_bus
from app.services.gemini_service import classify_score
from app.services.lead_service import (
    log_lead_activity,
    score_and_update_lead,
    serialize_lead,
)

router = APIRouter(tags=["Leads & CRM"])


def _build_lead_summary(db: Session) -> dict[str, int]:
    all_leads = db.query(Lead.status, Lead.classification).all()
    summary = {
        "total": len(all_leads),
        "new": 0,
        "contacted": 0,
        "qualified": 0,
        "converted": 0,
        "lost": 0,
        "hot": 0,
        "warm": 0,
        "cold": 0,
    }
    for status, classification in all_leads:
        s_key = (status or "").lower()
        c_key = (classification or "").lower()
        if s_key in summary:
            summary[s_key] += 1
        if c_key in summary:
            summary[c_key] += 1
    return summary


@router.post("/leads", response_model=LeadResponse, status_code=201)
def create_lead(payload: LeadCreate, db: Session = Depends(get_db)):
    lead = Lead(
        name=payload.name.strip(),
        email=payload.email.strip().lower(),
        phone=payload.phone.strip() if payload.phone else None,
        company=payload.company.strip() if payload.company else None,
        source=payload.source.strip() or "manual",
        website_name=payload.website_name.strip() if payload.website_name else None,
        message=payload.message.strip() if payload.message else None,
        status=payload.status,
        assigned_to=payload.assigned_to.strip() if payload.assigned_to else None,
        budget=payload.budget.strip() if payload.budget else None,
        notes=payload.notes.strip() if payload.notes else None,
        tags=payload.tags or [],
    )
    db.add(lead)
    db.commit()
    db.refresh(lead)

    log_lead_activity(
        db,
        lead.id,
        "created",
        f"Lead created via {lead.source}",
        metadata_json={"source": lead.source, "status": lead.status},
        created_by="crm",
    )

    if payload.auto_score:
        score_and_update_lead(db, lead, prefer_ai=True, emit_event=False)

    event_bus.publish(
        "lead.created",
        {"lead_id": lead.id, "lead": serialize_lead(lead)},
    )
    return lead


@router.post("/public/leads", response_model=LeadResponse, status_code=201)
def capture_public_lead(payload: PublicLeadCreate, db: Session = Depends(get_db)):
    """Public lead-capture endpoint for generated websites (auto-scores & triggers workflows)."""
    lead = Lead(
        name=payload.name.strip(),
        email=payload.email.strip().lower(),
        phone=payload.phone.strip() if payload.phone else None,
        company=payload.company.strip() if payload.company else None,
        source=payload.source.strip() or "public_website",
        website_name=payload.website_name.strip() if payload.website_name else "Generated Website",
        message=payload.message.strip() if payload.message else None,
        budget=payload.budget.strip() if payload.budget else None,
        status="New",
        tags=["website-capture"],
    )
    db.add(lead)
    db.commit()
    db.refresh(lead)

    log_lead_activity(
        db,
        lead.id,
        "created",
        f"Captured from public website '{lead.website_name}'",
        metadata_json={"source": lead.source, "website_name": lead.website_name},
        created_by="public_form",
    )

    score_and_update_lead(db, lead, prefer_ai=True, emit_event=False, created_by="auto_scorer")

    event_bus.publish(
        "lead.created",
        {"lead_id": lead.id, "lead": serialize_lead(lead)},
    )
    return lead


@router.get("/leads", response_model=LeadListResponse)
def list_leads(
    search: str | None = Query(default=None),
    status: str | None = Query(default=None),
    classification: str | None = Query(default=None),
    assigned_to: str | None = Query(default=None),
    source: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    query = db.query(Lead)

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Lead.name.ilike(term),
                Lead.email.ilike(term),
                Lead.company.ilike(term),
                Lead.phone.ilike(term),
                Lead.website_name.ilike(term),
            )
        )
    if status and status != "All":
        query = query.filter(Lead.status == status)
    if classification and classification != "All":
        query = query.filter(Lead.classification == classification)
    if assigned_to and assigned_to != "All":
        query = query.filter(Lead.assigned_to == assigned_to)
    if source and source != "All":
        query = query.filter(Lead.source == source)

    total = query.count()
    items = (
        query.order_by(Lead.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return LeadListResponse(
        items=items,
        total=total,
        summary=_build_lead_summary(db),
    )


@router.get("/leads/{lead_id}", response_model=LeadResponse)
def get_lead(lead_id: int, db: Session = Depends(get_db)):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    return lead


@router.patch("/leads/{lead_id}", response_model=LeadResponse)
def update_lead(lead_id: int, payload: LeadUpdate, db: Session = Depends(get_db)):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    updates = payload.model_dump(exclude_unset=True)
    changes: list[str] = []

    if "status" in updates and updates["status"] != lead.status:
        changes.append(f"status: {lead.status} → {updates['status']}")
        log_lead_activity(
            db,
            lead.id,
            "status_changed",
            f"Status changed from {lead.status} to {updates['status']}",
            metadata_json={"old_status": lead.status, "new_status": updates["status"]},
            created_by="user",
            commit=False,
        )

    if "assigned_to" in updates and updates["assigned_to"] != lead.assigned_to:
        changes.append(f"assigned_to: {lead.assigned_to or 'Unassigned'} → {updates['assigned_to'] or 'Unassigned'}")
        log_lead_activity(
            db,
            lead.id,
            "assigned",
            f"Lead assigned to {updates['assigned_to'] or 'Unassigned'}",
            metadata_json={"assigned_to": updates["assigned_to"]},
            created_by="user",
            commit=False,
        )

    for key, value in updates.items():
        if key == "email" and isinstance(value, str):
            value = value.strip().lower()
        elif isinstance(value, str):
            value = value.strip() or None
        setattr(lead, key, value)

    if "score" in updates and "classification" not in updates and updates["score"] is not None:
        lead.classification = classify_score(updates["score"])

    if not changes and updates:
        log_lead_activity(
            db,
            lead.id,
            "updated",
            f"Lead fields updated: {', '.join(updates.keys())}",
            metadata_json={"fields": list(updates.keys())},
            created_by="user",
            commit=False,
        )

    db.commit()
    db.refresh(lead)

    event_bus.publish(
        "lead.updated",
        {"lead_id": lead.id, "lead": serialize_lead(lead), "updated_fields": list(updates.keys())},
    )
    return lead


@router.delete("/leads/{lead_id}")
def delete_lead(lead_id: int, db: Session = Depends(get_db)):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    lead_snapshot = serialize_lead(lead)
    db.delete(lead)
    db.commit()

    event_bus.publish("lead.deleted", {"lead_id": lead_id, "lead": lead_snapshot})
    return {"status": "deleted", "id": lead_id}


@router.post("/leads/{lead_id}/score", response_model=LeadScoreResponse)
def score_existing_lead(lead_id: int, db: Session = Depends(get_db)):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    result = score_and_update_lead(db, lead, prefer_ai=True, emit_event=True)
    return result


@router.get("/leads/{lead_id}/activities", response_model=list[LeadActivityResponse])
def get_lead_activities(lead_id: int, db: Session = Depends(get_db)):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    return (
        db.query(LeadActivity)
        .filter(LeadActivity.lead_id == lead_id)
        .order_by(LeadActivity.created_at.desc())
        .all()
    )


@router.post("/leads/{lead_id}/activities", response_model=LeadActivityResponse, status_code=201)
def add_lead_activity(
    lead_id: int,
    payload: LeadActivityCreate,
    db: Session = Depends(get_db),
):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    return log_lead_activity(
        db,
        lead_id=lead_id,
        activity_type=payload.activity_type,
        description=payload.description,
        metadata_json=payload.metadata_json,
        created_by=payload.created_by,
    )

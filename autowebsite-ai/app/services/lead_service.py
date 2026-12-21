from typing import Any
from sqlalchemy.orm import Session

from app.models import Lead, LeadActivity
from app.services.event_bus import event_bus
from app.services.gemini_service import classify_score, score_lead_with_ai


def log_lead_activity(
    db: Session,
    lead_id: int,
    activity_type: str,
    description: str,
    metadata_json: dict[str, Any] | None = None,
    created_by: str = "system",
    commit: bool = True,
) -> LeadActivity:
    activity = LeadActivity(
        lead_id=lead_id,
        activity_type=activity_type,
        description=description,
        metadata_json=metadata_json or {},
        created_by=created_by,
    )
    db.add(activity)
    if commit:
        db.commit()
        db.refresh(activity)
    return activity


def serialize_lead(lead: Lead) -> dict[str, Any]:
    return {
        "id": lead.id,
        "name": lead.name,
        "email": lead.email,
        "phone": lead.phone,
        "company": lead.company,
        "source": lead.source,
        "website_name": lead.website_name,
        "message": lead.message,
        "status": lead.status,
        "assigned_to": lead.assigned_to,
        "budget": lead.budget,
        "score": lead.score,
        "classification": lead.classification,
        "score_reason": lead.score_reason,
        "notes": lead.notes,
        "tags": lead.tags or [],
        "created_at": lead.created_at.isoformat() if lead.created_at else None,
        "updated_at": lead.updated_at.isoformat() if lead.updated_at else None,
    }


def score_and_update_lead(
    db: Session,
    lead: Lead,
    prefer_ai: bool = True,
    emit_event: bool = True,
    created_by: str = "ai_scorer",
) -> dict[str, Any]:
    result = score_lead_with_ai(
        {
            "name": lead.name,
            "email": lead.email,
            "phone": lead.phone,
            "company": lead.company,
            "source": lead.source,
            "message": lead.message,
            "budget": lead.budget,
            "status": lead.status,
        },
        prefer_ai=prefer_ai,
    )
    lead.score = result.score
    lead.classification = classify_score(result.score)
    lead.score_reason = result.reason
    db.add(lead)
    log_lead_activity(
        db,
        lead.id,
        "scored",
        f"Lead scored {lead.score}/100 ({lead.classification}) via {result.engine}: {result.reason}",
        metadata_json=result.model_dump(),
        created_by=created_by,
        commit=False,
    )
    db.commit()
    db.refresh(lead)

    if emit_event:
        event_bus.publish(
            "lead.scored",
            {
                "lead_id": lead.id,
                "lead": serialize_lead(lead),
                "score": lead.score,
                "classification": lead.classification,
            },
        )
    return result.model_dump()

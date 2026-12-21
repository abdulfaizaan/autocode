from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import DeadLetterEvent, EventRecord
from app.schemas import (
    DeadLetterResponse,
    EventPublishRequest,
    EventRecordResponse,
    EventStatsResponse,
)
from app.services.event_bus import EVENT_TOPIC_MAP, TOPICS, event_bus

router = APIRouter(prefix="/events", tags=["Kafka / Event Backbone"])


@router.get("/topics")
def list_topics():
    return {
        "topics": TOPICS,
        "event_topic_map": EVENT_TOPIC_MAP,
        "broker": event_bus.broker_name,
    }


@router.get("/stats", response_model=EventStatsResponse)
def get_event_stats():
    return event_bus.get_stats()


@router.get("/health")
def events_health():
    stats = event_bus.get_stats()
    return {
        "status": "healthy",
        "broker": stats["broker"],
        "kafka_enabled": stats["kafka_enabled"],
        "kafka_connected": stats["kafka_connected"],
        "worker_running": stats["worker_running"],
        "dlq_unresolved": stats["dlq_unresolved"],
    }


@router.post("/publish")
def publish_event(payload: EventPublishRequest):
    envelope = event_bus.publish(
        event_type=payload.event_type,
        payload=payload.payload,
        topic=payload.topic,
    )
    return {"status": "published", "event": envelope}


@router.get("", response_model=list[EventRecordResponse])
def list_events(
    topic: str | None = Query(default=None),
    event_type: str | None = Query(default=None),
    status: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = db.query(EventRecord)
    if topic:
        query = query.filter(EventRecord.topic == topic)
    if event_type:
        query = query.filter(EventRecord.event_type == event_type)
    if status:
        query = query.filter(EventRecord.status == status)
    return query.order_by(EventRecord.created_at.desc()).limit(limit).all()


@router.get("/dlq", response_model=list[DeadLetterResponse])
def list_dlq(
    unresolved_only: bool = Query(default=False),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = db.query(DeadLetterEvent)
    if unresolved_only:
        query = query.filter(DeadLetterEvent.resolved.is_(False))
    return query.order_by(DeadLetterEvent.created_at.desc()).limit(limit).all()


@router.post("/dlq/{dlq_id}/replay")
def replay_dlq_event(dlq_id: int):
    envelope = event_bus.replay_dlq(dlq_id)
    if not envelope:
        raise HTTPException(status_code=404, detail="Dead-letter event not found.")
    return {"status": "replayed", "event": envelope}

import json
import logging
import queue
import threading
import time
import uuid
from collections import defaultdict
from collections.abc import Callable
from typing import Any

from sqlalchemy import func

from app.config import settings
from app.database import SessionLocal
from app.models import DeadLetterEvent, EventRecord, utcnow

logger = logging.getLogger("autosite.events")

# Configured topic map for Kafka / Redpanda & in-process event bus
TOPICS: list[str] = [
    "autosite.sites",
    "autosite.leads",
    "autosite.workflows",
    "autosite.messaging",
    "autosite.webhooks",
    "autosite.dlq",
]

EVENT_TOPIC_MAP: dict[str, str] = {
    "site.generated": "autosite.sites",
    "content.generated": "autosite.sites",
    "lead.created": "autosite.leads",
    "lead.updated": "autosite.leads",
    "lead.scored": "autosite.leads",
    "lead.deleted": "autosite.leads",
    "workflow.triggered": "autosite.workflows",
    "workflow.completed": "autosite.workflows",
    "workflow.failed": "autosite.workflows",
    "email.sent": "autosite.messaging",
    "whatsapp.sent": "autosite.messaging",
    "webhook.received": "autosite.webhooks",
    "webhook.sent": "autosite.webhooks",
}

EventHandler = Callable[[str, dict[str, Any], str], None]


def resolve_topic(event_type: str, explicit_topic: str | None = None) -> str:
    if explicit_topic:
        return explicit_topic
    if event_type in EVENT_TOPIC_MAP:
        return EVENT_TOPIC_MAP[event_type]
    prefix = event_type.split(".")[0]
    candidate = f"autosite.{prefix}s"
    return candidate if candidate in TOPICS else "autosite.leads"


class EventBus:
    """
    Hybrid Event Backbone:
    - Uses Kafka / Redpanda via kafka-python-ng when KAFKA_ENABLED=true and broker is reachable.
    - Otherwise uses a persistent SQLite-backed in-process queue + background worker thread
      with retries and Dead-Letter Queue (DLQ).
    """

    def __init__(self) -> None:
        self._subscribers: dict[str, list[EventHandler]] = defaultdict(list)
        self._queue: queue.Queue[dict[str, Any]] = queue.Queue()
        self._worker_thread: threading.Thread | None = None
        self._stop_event = threading.Event()
        self._kafka_producer = None
        self._kafka_connected = False
        self._lock = threading.Lock()
        self._init_kafka_if_enabled()

    def _init_kafka_if_enabled(self) -> None:
        if not settings.KAFKA_ENABLED:
            return
        try:
            from kafka import KafkaProducer  # type: ignore

            servers = [s.strip() for s in settings.KAFKA_BOOTSTRAP_SERVERS.split(",") if s.strip()]
            self._kafka_producer = KafkaProducer(
                bootstrap_servers=servers,
                client_id=settings.KAFKA_CLIENT_ID,
                value_serializer=lambda v: json.dumps(v, default=str).encode("utf-8"),
                key_serializer=lambda k: k.encode("utf-8") if k else None,
                retries=3,
                request_timeout_ms=5000,
            )
            self._kafka_connected = True
            logger.info("Connected to Kafka/Redpanda at %s", settings.KAFKA_BOOTSTRAP_SERVERS)
        except Exception as exc:
            self._kafka_producer = None
            self._kafka_connected = False
            logger.warning(
                "Kafka enabled but unreachable (%s); falling back to in-process event worker.",
                exc,
            )

    @property
    def broker_name(self) -> str:
        return "kafka" if self._kafka_connected else "in_process"

    @property
    def kafka_connected(self) -> bool:
        return self._kafka_connected

    @property
    def worker_running(self) -> bool:
        return bool(self._worker_thread and self._worker_thread.is_alive())

    @property
    def queue_depth(self) -> int:
        return self._queue.qsize()

    def subscribe(self, event_pattern: str, handler: EventHandler) -> None:
        """Subscribe a handler to an exact event_type or '*' wildcard."""
        with self._lock:
            if handler not in self._subscribers[event_pattern]:
                self._subscribers[event_pattern].append(handler)

    def start_worker(self) -> None:
        if self.worker_running:
            return
        self._stop_event.clear()
        self._worker_thread = threading.Thread(
            target=self._worker_loop,
            name="autosite-event-worker",
            daemon=True,
        )
        self._worker_thread.start()
        logger.info("Event worker started (broker=%s)", self.broker_name)

    def stop_worker(self) -> None:
        self._stop_event.set()
        if self._worker_thread and self._worker_thread.is_alive():
            self._worker_thread.join(timeout=2.0)
        if self._kafka_producer:
            try:
                self._kafka_producer.flush(timeout=2.0)
                self._kafka_producer.close(timeout=2.0)
            except Exception:
                pass

    def _worker_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                envelope = self._queue.get(timeout=0.25)
            except queue.Empty:
                continue
            try:
                self.dispatch_envelope(envelope)
            finally:
                self._queue.task_done()

    def publish(
        self,
        event_type: str,
        payload: dict[str, Any] | None = None,
        topic: str | None = None,
        sync: bool = False,
        event_id: str | None = None,
    ) -> dict[str, Any]:
        evt_id = event_id or str(uuid.uuid4())
        resolved_topic = resolve_topic(event_type, topic)
        safe_payload = payload or {}

        envelope = {
            "event_id": evt_id,
            "topic": resolved_topic,
            "event_type": event_type,
            "payload": safe_payload,
            "created_at": utcnow().isoformat(),
        }

        broker = self.broker_name

        # Persist event record for audit/monitoring
        db = SessionLocal()
        try:
            existing = db.query(EventRecord).filter(EventRecord.event_id == evt_id).first()
            if not existing:
                record = EventRecord(
                    event_id=evt_id,
                    topic=resolved_topic,
                    event_type=event_type,
                    payload=safe_payload,
                    status="published",
                    attempts=0,
                    broker=broker,
                )
                db.add(record)
                db.commit()
        except Exception as exc:
            logger.error("Failed to persist event %s: %s", evt_id, exc)
            db.rollback()
        finally:
            db.close()

        # Publish to Kafka / Redpanda if connected
        if self._kafka_connected and self._kafka_producer is not None:
            try:
                self._kafka_producer.send(resolved_topic, key=evt_id, value=envelope)
                self._kafka_producer.flush(timeout=2.0)
            except Exception as exc:
                logger.warning("Kafka publish failed for %s (%s); processing via fallback queue.", evt_id, exc)

        if sync or not self.worker_running:
            self.dispatch_envelope(envelope)
        else:
            self._queue.put(envelope)

        return envelope

    def _get_handlers(self, event_type: str) -> list[EventHandler]:
        with self._lock:
            handlers = list(self._subscribers.get(event_type, []))
            handlers.extend(self._subscribers.get("*", []))
        return handlers

    def dispatch_envelope(self, envelope: dict[str, Any]) -> bool:
        evt_id = envelope["event_id"]
        event_type = envelope["event_type"]
        topic = envelope["topic"]
        payload = envelope.get("payload") or {}
        handlers = self._get_handlers(event_type)

        max_retries = max(1, settings.EVENT_MAX_RETRIES)
        attempts = 0
        last_error: str | None = None

        for attempt in range(1, max_retries + 1):
            attempts = attempt
            try:
                for handler in handlers:
                    handler(event_type, payload, evt_id)
                last_error = None
                break
            except Exception as exc:
                last_error = str(exc)
                logger.warning(
                    "Event %s (%s) attempt %d/%d failed: %s",
                    evt_id,
                    event_type,
                    attempt,
                    max_retries,
                    exc,
                )
                if attempt < max_retries:
                    self._update_event_status(evt_id, "retrying", attempts, last_error)
                    time.sleep(min(0.2 * attempt, 1.0))

        if last_error is None:
            self._update_event_status(evt_id, "processed", attempts, None)
            return True

        self._update_event_status(evt_id, "dead_letter", attempts, last_error)
        self._push_to_dlq(evt_id, topic, event_type, payload, last_error, attempts)
        return False

    def _update_event_status(
        self,
        event_id: str,
        status: str,
        attempts: int,
        last_error: str | None,
    ) -> None:
        db = SessionLocal()
        try:
            record = db.query(EventRecord).filter(EventRecord.event_id == event_id).first()
            if record:
                record.status = status
                record.attempts = attempts
                record.last_error = last_error
                if status == "processed":
                    record.processed_at = utcnow()
                db.commit()
        except Exception as exc:
            logger.error("Failed to update event %s: %s", event_id, exc)
            db.rollback()
        finally:
            db.close()

    def _push_to_dlq(
        self,
        event_id: str,
        topic: str,
        event_type: str,
        payload: dict[str, Any],
        error_message: str,
        attempts: int,
    ) -> None:
        db = SessionLocal()
        try:
            dlq = DeadLetterEvent(
                event_id=event_id,
                topic=topic,
                event_type=event_type,
                payload=payload,
                error_message=error_message,
                attempts=attempts,
                resolved=False,
            )
            db.add(dlq)
            db.commit()
        except Exception as exc:
            logger.error("Failed to write DLQ event %s: %s", event_id, exc)
            db.rollback()
        finally:
            db.close()

    def replay_dlq(self, dlq_id: int) -> dict[str, Any] | None:
        db = SessionLocal()
        try:
            dlq = db.query(DeadLetterEvent).filter(DeadLetterEvent.id == dlq_id).first()
            if not dlq:
                return None
            event_type = dlq.event_type
            topic = dlq.topic
            payload = dlq.payload
            dlq.resolved = True
            dlq.resolved_at = utcnow()
            db.commit()
        finally:
            db.close()

        return self.publish(
            event_type=event_type,
            payload=payload,
            topic=topic,
            sync=True,
        )

    def get_stats(self) -> dict[str, Any]:
        db = SessionLocal()
        try:
            status_rows = (
                db.query(EventRecord.status, func.count(EventRecord.id))
                .group_by(EventRecord.status)
                .all()
            )
            topic_rows = (
                db.query(EventRecord.topic, func.count(EventRecord.id))
                .group_by(EventRecord.topic)
                .all()
            )
            dlq_unresolved = (
                db.query(func.count(DeadLetterEvent.id))
                .filter(DeadLetterEvent.resolved.is_(False))
                .scalar()
                or 0
            )
        finally:
            db.close()

        counts = {status: count for status, count in status_rows}
        topic_counts = {topic: count for topic, count in topic_rows}
        return {
            "broker": self.broker_name,
            "kafka_enabled": settings.KAFKA_ENABLED,
            "kafka_connected": self._kafka_connected,
            "worker_running": self.worker_running,
            "queue_depth": self.queue_depth,
            "topics": TOPICS,
            "counts": {
                "published": counts.get("published", 0),
                "processed": counts.get("processed", 0),
                "retrying": counts.get("retrying", 0),
                "dead_letter": counts.get("dead_letter", 0),
                "total": sum(counts.values()),
            },
            "topic_counts": topic_counts,
            "dlq_unresolved": dlq_unresolved,
        }


event_bus = EventBus()

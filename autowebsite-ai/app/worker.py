"""
Standalone background consumer worker for Kafka / Redpanda.

Usage:
    python -m app.worker
"""
import json
import logging
import signal
import sys
import time

from app.config import settings
from app.database import init_db
from app.services.event_bus import TOPICS, event_bus
from app.services.seed_service import seed_initial_data
from app.services.workflow_engine import register_event_consumers

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("autosite.worker")

_running = True


def _handle_stop(_signum, _frame):
    global _running
    logger.info("Shutdown signal received; stopping worker...")
    _running = False


def run_worker() -> None:
    signal.signal(signal.SIGINT, _handle_stop)
    signal.signal(signal.SIGTERM, _handle_stop)

    init_db()
    seed_initial_data()
    register_event_consumers()

    if not settings.KAFKA_ENABLED:
        logger.info("KAFKA_ENABLED=false; running in-process fallback worker loop.")
        event_bus.start_worker()
        try:
            while _running:
                time.sleep(0.5)
        finally:
            event_bus.stop_worker()
        return

    try:
        from kafka import KafkaConsumer  # type: ignore
    except ImportError:
        logger.error("kafka-python-ng is not installed. Run: pip install kafka-python-ng")
        sys.exit(1)

    servers = [s.strip() for s in settings.KAFKA_BOOTSTRAP_SERVERS.split(",") if s.strip()]
    consume_topics = [topic for topic in TOPICS if topic != "autosite.dlq"]
    logger.info("Starting Kafka consumer for topics=%s group=%s", consume_topics, settings.KAFKA_CONSUMER_GROUP)

    consumer = KafkaConsumer(
        *consume_topics,
        bootstrap_servers=servers,
        group_id=settings.KAFKA_CONSUMER_GROUP,
        auto_offset_reset="earliest",
        enable_auto_commit=True,
        value_deserializer=lambda b: json.loads(b.decode("utf-8")),
    )

    try:
        while _running:
            batches = consumer.poll(timeout_ms=500)
            for _tp, messages in batches.items():
                for msg in messages:
                    envelope = msg.value
                    if isinstance(envelope, dict) and "event_type" in envelope:
                        event_bus.dispatch_envelope(envelope)
    finally:
        consumer.close()
        logger.info("Kafka consumer closed cleanly.")


if __name__ == "__main__":
    run_worker()

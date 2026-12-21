import logging
import uuid
from typing import Any

from app.database import SessionLocal
from app.models import GenerationJob, utcnow
from app.services.event_bus import event_bus
from app.services.gemini_service import (
    generate_marketing_content,
    generate_website_content,
)

logger = logging.getLogger("autosite.jobs")


def create_job(job_type: str, input_payload: dict[str, Any]) -> GenerationJob:
    job_id = str(uuid.uuid4())
    db = SessionLocal()
    try:
        job = GenerationJob(
            id=job_id,
            job_type=job_type,
            status="queued",
            progress=0,
            current_step="Queued for AI processing",
            input_payload=input_payload,
        )
        db.add(job)
        db.commit()
        db.refresh(job)
        return job
    finally:
        db.close()


def _update_job(
    job_id: str,
    *,
    status: str | None = None,
    progress: int | None = None,
    current_step: str | None = None,
    result_payload: dict[str, Any] | None = None,
    error_message: str | None = None,
    completed: bool = False,
) -> None:
    db = SessionLocal()
    try:
        job = db.query(GenerationJob).filter(GenerationJob.id == job_id).first()
        if not job:
            return
        if status is not None:
            job.status = status
        if progress is not None:
            job.progress = max(0, min(100, progress))
        if current_step is not None:
            job.current_step = current_step
        if result_payload is not None:
            job.result_payload = result_payload
        if error_message is not None:
            job.error_message = error_message
        if completed:
            job.completed_at = utcnow()
        db.commit()
    finally:
        db.close()


def run_generate_site_job(job_id: str, business_details: dict[str, Any]) -> None:
    """Orchestrate website generation asynchronously with persistent step progress."""
    try:
        _update_job(
            job_id,
            status="running",
            progress=15,
            current_step="Validating business brief & preparing prompt",
        )
        _update_job(
            job_id,
            progress=40,
            current_step="Generating website pages, copy & structure with Gemini",
        )

        generated = generate_website_content(business_details)
        website_data = generated.model_dump()

        _update_job(
            job_id,
            progress=80,
            current_step="Finalizing SEO metadata & publishing event",
        )

        event_bus.publish(
            "site.generated",
            {
                "job_id": job_id,
                "business_name": website_data.get("business_name"),
                "category": business_details.get("business_category"),
                "pages_count": len(website_data.get("pages", [])),
            },
        )

        _update_job(
            job_id,
            status="completed",
            progress=100,
            current_step="Website generation completed",
            result_payload={"status": "success", "website": website_data},
            completed=True,
        )
    except Exception as exc:
        logger.error("Generation job %s failed: %s", job_id, exc)
        _update_job(
            job_id,
            status="failed",
            current_step="Generation failed",
            error_message=str(exc),
            completed=True,
        )


def run_generate_content_job(job_id: str, content_details: dict[str, Any]) -> None:
    """Orchestrate AI content generation asynchronously with step progress."""
    try:
        _update_job(
            job_id,
            status="running",
            progress=25,
            current_step="Preparing content prompt",
        )
        generated = generate_marketing_content(content_details)
        result = generated.model_dump()

        event_bus.publish(
            "content.generated",
            {
                "job_id": job_id,
                "business_name": content_details.get("business_name"),
                "content_type": content_details.get("content_type"),
            },
        )

        _update_job(
            job_id,
            status="completed",
            progress=100,
            current_step="Content generation completed",
            result_payload=result,
            completed=True,
        )
    except Exception as exc:
        logger.error("Content job %s failed: %s", job_id, exc)
        _update_job(
            job_id,
            status="failed",
            current_step="Content generation failed",
            error_message=str(exc),
            completed=True,
        )

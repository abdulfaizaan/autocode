from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import GenerationJob
from app.schemas import (
    ContentGenerationRequest,
    ContentGenerationResponse,
    JobCreateResponse,
    JobStatusResponse,
    LeadScoreRequest,
    LeadScoreResponse,
    RewriteRequest,
    RewriteResponse,
    SEOGenerationRequest,
    SEOGenerationResponse,
    WebsiteGenerationRequest,
)
from app.services.event_bus import event_bus
from app.services.gemini_service import (
    generate_marketing_content,
    generate_seo_content,
    generate_website_content,
    rewrite_text,
    score_lead_with_ai,
)
from app.services.job_service import (
    create_job,
    run_generate_content_job,
    run_generate_site_job,
)

router = APIRouter(tags=["AI Service"])


@router.post("/generate-site")
def generate_site(request: WebsiteGenerationRequest):
    try:
        business_details = request.model_dump()
        generated_content = generate_website_content(business_details)
        website_dict = generated_content.model_dump()

        event_bus.publish(
            "site.generated",
            {
                "business_name": website_dict.get("business_name"),
                "category": business_details.get("business_category"),
                "pages_count": len(website_dict.get("pages", [])),
            },
        )

        return {
            "status": "success",
            "website": website_dict,
        }
    except Exception as error:
        print(f"Website generation failed: {error}")
        raise HTTPException(
            status_code=502,
            detail="AI website generation failed. Please try again.",
        )


@router.post("/ai/rewrite", response_model=RewriteResponse)
def rewrite_content(request: RewriteRequest):
    cleaned_text = request.text.strip()
    if len(cleaned_text) < 3:
        raise HTTPException(
            status_code=422,
            detail="Text must contain at least 3 non-whitespace characters.",
        )

    try:
        cleaned_instructions = request.instructions.strip() if request.instructions else None
        rewritten = rewrite_text(
            text=cleaned_text,
            tone=request.tone,
            length=request.length,
            instructions=cleaned_instructions,
        )
        return RewriteResponse(
            original_text=request.text,
            rewritten_text=rewritten,
            tone=request.tone,
            length=request.length,
        )
    except HTTPException:
        raise
    except Exception as error:
        print(f"Content rewriting failed: {error}")
        raise HTTPException(
            status_code=502,
            detail="AI content rewriting failed. Please try again.",
        )


@router.post("/ai/generate-seo", response_model=SEOGenerationResponse)
def generate_seo(request: SEOGenerationRequest):
    business_name = request.business_name.strip()
    business_description = request.business_description.strip()
    page_name = request.page_name.strip()
    page_content = request.page_content.strip()

    if (
        len(business_name) < 2
        or len(business_description) < 10
        or len(page_name) < 2
        or len(page_content) < 10
    ):
        raise HTTPException(
            status_code=422,
            detail="Please provide valid business details and page content (at least 10 characters for descriptions/content).",
        )

    cleaned_keywords = [
        kw.strip()
        for kw in (request.existing_keywords or [])
        if kw and kw.strip()
    ]

    try:
        return generate_seo_content({
            "business_name": business_name,
            "business_description": business_description,
            "page_name": page_name,
            "page_content": page_content,
            "target_audience": request.target_audience.strip() if request.target_audience else None,
            "existing_keywords": cleaned_keywords,
        })
    except HTTPException:
        raise
    except Exception as error:
        print(f"SEO generation failed: {error}")
        raise HTTPException(
            status_code=502,
            detail="AI SEO generation failed. Please try again.",
        )


@router.post("/ai/generate-content", response_model=ContentGenerationResponse)
def generate_content(request: ContentGenerationRequest):
    try:
        result = generate_marketing_content(request.model_dump())
        event_bus.publish(
            "content.generated",
            {
                "business_name": request.business_name,
                "content_type": request.content_type,
                "topic": request.topic,
            },
        )
        return result
    except HTTPException:
        raise
    except Exception as error:
        print(f"Content generation failed: {error}")
        raise HTTPException(
            status_code=502,
            detail="AI content generation failed. Please try again.",
        )


@router.post("/ai/score-lead", response_model=LeadScoreResponse)
def score_lead(request: LeadScoreRequest):
    return score_lead_with_ai(request.model_dump(), prefer_ai=True)


# ============================================================
# Asynchronous Generation Job Queue & Progress Tracking
# ============================================================

@router.post("/jobs/generate-site", response_model=JobCreateResponse, status_code=202)
def enqueue_generate_site_job(
    request: WebsiteGenerationRequest,
    background_tasks: BackgroundTasks,
):
    payload = request.model_dump()
    job = create_job("generate_site", payload)
    background_tasks.add_task(run_generate_site_job, job.id, payload)
    return JobCreateResponse(
        job_id=job.id,
        job_type=job.job_type,
        status=job.status,
        progress=job.progress,
        current_step=job.current_step,
    )


@router.post("/jobs/generate-content", response_model=JobCreateResponse, status_code=202)
def enqueue_generate_content_job(
    request: ContentGenerationRequest,
    background_tasks: BackgroundTasks,
):
    payload = request.model_dump()
    job = create_job("generate_content", payload)
    background_tasks.add_task(run_generate_content_job, job.id, payload)
    return JobCreateResponse(
        job_id=job.id,
        job_type=job.job_type,
        status=job.status,
        progress=job.progress,
        current_step=job.current_step,
    )


@router.get("/jobs", response_model=list[JobStatusResponse])
def list_jobs(
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    return (
        db.query(GenerationJob)
        .order_by(GenerationJob.created_at.desc())
        .limit(limit)
        .all()
    )


@router.get("/jobs/{job_id}", response_model=JobStatusResponse)
def get_job_status(job_id: str, db: Session = Depends(get_db)):
    job = db.query(GenerationJob).filter(GenerationJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job

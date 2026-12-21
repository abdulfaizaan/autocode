from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field


# ============================================================
# Phase 1: Existing AI Website, Rewrite & SEO Schemas
# ============================================================

class WebsiteGenerationRequest(BaseModel):
    business_name: str = Field(..., min_length=2)
    business_description: str = Field(..., min_length=10)
    business_category: str = Field(..., min_length=2)
    target_audience: str | None = None
    preferred_style: str | None = None


class WebsiteSection(BaseModel):
    heading: str
    content: str


class WebsitePage(BaseModel):
    page_name: str
    title: str
    sections: list[WebsiteSection]


class SEOContent(BaseModel):
    meta_title: str
    meta_description: str
    keywords: list[str]


class WebsiteContentResponse(BaseModel):
    business_name: str
    tagline: str
    pages: list[WebsitePage]
    seo: SEOContent


RewriteTone = Literal["professional", "friendly", "persuasive", "casual"]
RewriteLength = Literal["shorter", "similar", "longer"]


class RewriteRequest(BaseModel):
    text: str = Field(..., min_length=3, max_length=5000)
    tone: RewriteTone = "professional"
    length: RewriteLength = "similar"
    instructions: str | None = Field(default=None, max_length=500)


class RewriteGeminiOutput(BaseModel):
    rewritten_text: str


class RewriteResponse(BaseModel):
    original_text: str
    rewritten_text: str
    tone: RewriteTone
    length: RewriteLength


class SEOGenerationRequest(BaseModel):
    business_name: str = Field(..., min_length=2, max_length=120)
    business_description: str = Field(..., min_length=10, max_length=3000)
    page_name: str = Field(..., min_length=2, max_length=80)
    page_content: str = Field(..., min_length=10, max_length=8000)
    target_audience: str | None = Field(default=None, max_length=300)
    existing_keywords: list[str] | None = None


class SEOGenerationResponse(BaseModel):
    meta_title: str
    meta_description: str
    keywords: list[str]
    suggestions: list[str]


# ============================================================
# Phase 1: New AI Content Generation, Lead Scoring & Jobs
# ============================================================

ContentType = Literal[
    "hero_copy",
    "blog_post",
    "faq",
    "email_copy",
    "whatsapp_copy",
    "social_post",
    "product_description",
    "service_description",
]


class ContentGenerationRequest(BaseModel):
    content_type: ContentType = "hero_copy"
    topic: str = Field(..., min_length=3, max_length=300)
    business_name: str = Field(..., min_length=2, max_length=120)
    business_description: str | None = Field(default=None, max_length=2000)
    tone: RewriteTone = "professional"
    target_audience: str | None = Field(default=None, max_length=300)
    keywords: list[str] = Field(default_factory=list)
    instructions: str | None = Field(default=None, max_length=500)


class ContentGenerationResponse(BaseModel):
    content_type: ContentType
    headline: str
    body: str
    call_to_action: str
    variants: list[str] = Field(default_factory=list)


LeadClassification = Literal["Hot", "Warm", "Cold"]
LeadStatus = Literal["New", "Contacted", "Qualified", "Converted", "Lost"]


class LeadScoreRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: str = Field(..., min_length=3, max_length=255)
    phone: str | None = None
    company: str | None = None
    source: str | None = "website"
    message: str | None = None
    budget: str | None = None
    status: str | None = "New"


class LeadScoreResponse(BaseModel):
    score: int = Field(..., ge=0, le=100)
    classification: LeadClassification
    reason: str
    recommended_action: str
    factors: list[str] = Field(default_factory=list)
    engine: Literal["gemini", "heuristic"] = "heuristic"


class JobCreateResponse(BaseModel):
    job_id: str
    job_type: str
    status: str
    progress: int
    current_step: str


class JobStatusResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    job_type: str
    status: str
    progress: int
    current_step: str
    result_payload: dict[str, Any] | None = None
    error_message: str | None = None
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None = None


# ============================================================
# Phase 2: Leads / CRM Schemas
# ============================================================

class LeadCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str | None = Field(default=None, max_length=50)
    company: str | None = Field(default=None, max_length=160)
    source: str = Field(default="manual", max_length=80)
    website_name: str | None = Field(default=None, max_length=160)
    message: str | None = Field(default=None, max_length=3000)
    status: LeadStatus = "New"
    assigned_to: str | None = Field(default=None, max_length=120)
    budget: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=3000)
    tags: list[str] = Field(default_factory=list)
    auto_score: bool = False


class PublicLeadCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str | None = Field(default=None, max_length=50)
    company: str | None = Field(default=None, max_length=160)
    website_name: str | None = Field(default="Generated Website", max_length=160)
    message: str | None = Field(default=None, max_length=3000)
    budget: str | None = Field(default=None, max_length=80)
    source: str = Field(default="public_website", max_length=80)


class LeadUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    email: str | None = Field(default=None, min_length=5, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str | None = Field(default=None, max_length=50)
    company: str | None = Field(default=None, max_length=160)
    source: str | None = Field(default=None, max_length=80)
    website_name: str | None = Field(default=None, max_length=160)
    message: str | None = Field(default=None, max_length=3000)
    status: LeadStatus | None = None
    assigned_to: str | None = Field(default=None, max_length=120)
    budget: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=3000)
    tags: list[str] | None = None
    score: int | None = Field(default=None, ge=0, le=100)
    classification: LeadClassification | None = None


class LeadActivityCreate(BaseModel):
    activity_type: str = Field(default="note", max_length=50)
    description: str = Field(..., min_length=1, max_length=2000)
    metadata_json: dict[str, Any] = Field(default_factory=dict)
    created_by: str = Field(default="user", max_length=100)


class LeadActivityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    lead_id: int
    activity_type: str
    description: str
    metadata_json: dict[str, Any]
    created_by: str
    created_at: datetime


class LeadResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: str
    phone: str | None = None
    company: str | None = None
    source: str
    website_name: str | None = None
    message: str | None = None
    status: str
    assigned_to: str | None = None
    budget: str | None = None
    score: int
    classification: str
    score_reason: str | None = None
    notes: str | None = None
    tags: list[str]
    created_at: datetime
    updated_at: datetime


class LeadListResponse(BaseModel):
    items: list[LeadResponse]
    total: int
    summary: dict[str, int]


# ============================================================
# Phase 3: Workflow Automation Schemas
# ============================================================

ConditionOperator = Literal[
    "equals",
    "not_equals",
    "contains",
    "gt",
    "gte",
    "lt",
    "lte",
    "exists",
    "in",
]

ActionBranch = Literal["always", "yes", "no"]

ActionType = Literal[
    "send_email",
    "send_whatsapp",
    "score_lead",
    "update_lead_status",
    "add_lead_note",
    "add_to_nurturing",
    "assign_lead",
    "send_webhook",
    "slack_notify",
    "http_request",
]


class WorkflowCondition(BaseModel):
    field: str = Field(..., min_length=1, max_length=120)
    operator: ConditionOperator = "equals"
    value: Any = None


class WorkflowAction(BaseModel):
    id: str | None = None
    name: str | None = None
    type: ActionType
    branch: ActionBranch = "always"
    config: dict[str, Any] = Field(default_factory=dict)
    next_step: str | None = None


class WorkflowCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=140)
    description: str = Field(default="", max_length=1000)
    category: str = Field(default="Custom", max_length=60)
    status: Literal["Active", "Paused"] = "Paused"
    trigger_event: str = Field(default="lead.created", max_length=80)
    trigger_config: dict[str, Any] = Field(default_factory=dict)
    conditions: list[WorkflowCondition] = Field(default_factory=list)
    actions: list[WorkflowAction] = Field(default_factory=list)


class WorkflowUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=140)
    description: str | None = Field(default=None, max_length=1000)
    category: str | None = Field(default=None, max_length=60)
    status: Literal["Active", "Paused"] | None = None
    trigger_event: str | None = Field(default=None, max_length=80)
    trigger_config: dict[str, Any] | None = None
    conditions: list[WorkflowCondition] | None = None
    actions: list[WorkflowAction] | None = None


class WorkflowResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str
    category: str
    status: str
    trigger_event: str
    trigger_config: dict[str, Any]
    conditions: list[dict[str, Any]]
    actions: list[dict[str, Any]]
    runs_count: int
    last_run_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class WorkflowRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    workflow_id: int
    trigger_event: str
    trigger_payload: dict[str, Any]
    status: str
    condition_result: bool | None = None
    steps_log: list[dict[str, Any]]
    error_message: str | None = None
    retry_count: int
    started_at: datetime
    completed_at: datetime | None = None


class WorkflowExecuteRequest(BaseModel):
    payload: dict[str, Any] = Field(default_factory=dict)
    force: bool = True


# ============================================================
# Phase 4: Messaging Schemas (Email & WhatsApp)
# ============================================================

class TemplateCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    channel: Literal["email", "whatsapp"]
    subject: str | None = Field(default=None, max_length=200)
    body: str = Field(..., min_length=1, max_length=10000)
    variables: list[str] = Field(default_factory=list)
    is_default: bool = False


class TemplateUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    subject: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, min_length=1, max_length=10000)
    variables: list[str] | None = None
    is_default: bool | None = None


class TemplateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    channel: str
    subject: str | None = None
    body: str
    variables: list[str]
    is_default: bool
    created_at: datetime
    updated_at: datetime


class SendEmailRequest(BaseModel):
    to_email: str = Field(..., pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    subject: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, max_length=10000)
    template_id: int | None = None
    template_name: str | None = None
    variables: dict[str, Any] = Field(default_factory=dict)
    lead_id: int | None = None
    workflow_run_id: int | None = None


class SendWhatsAppRequest(BaseModel):
    to_phone: str = Field(..., min_length=7, max_length=40)
    body: str | None = Field(default=None, max_length=4096)
    template_id: int | None = None
    template_name: str | None = None
    variables: dict[str, Any] = Field(default_factory=dict)
    lead_id: int | None = None
    workflow_run_id: int | None = None


class MessageLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    channel: str
    provider: str
    recipient: str
    subject: str | None = None
    body: str
    template_id: int | None = None
    lead_id: int | None = None
    workflow_run_id: int | None = None
    status: str
    provider_message_id: str | None = None
    error_message: str | None = None
    retry_count: int
    created_at: datetime


# ============================================================
# Phase 5: External Webhooks & API Actions
# ============================================================

class WebhookEndpointCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=140)
    direction: Literal["inbound", "outbound"]
    endpoint_key: str | None = Field(default=None, max_length=80)
    url: str | None = Field(default=None, max_length=500)
    secret: str | None = Field(default=None, max_length=255)
    events: list[str] = Field(default_factory=lambda: ["lead.created"])
    headers: dict[str, str] = Field(default_factory=dict)
    auth_type: Literal["none", "bearer", "api_key", "hmac"] = "hmac"
    auth_value: str | None = Field(default=None, max_length=500)
    is_active: bool = True
    retry_max: int = Field(default=3, ge=1, le=5)


class WebhookEndpointUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=140)
    url: str | None = Field(default=None, max_length=500)
    secret: str | None = Field(default=None, max_length=255)
    events: list[str] | None = None
    headers: dict[str, str] | None = None
    auth_type: Literal["none", "bearer", "api_key", "hmac"] | None = None
    auth_value: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None
    retry_max: int | None = Field(default=None, ge=1, le=5)


class WebhookEndpointResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    direction: str
    endpoint_key: str
    url: str | None = None
    events: list[str]
    headers: dict[str, str]
    auth_type: str
    is_active: bool
    retry_max: int
    last_triggered_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class WebhookLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    endpoint_id: int | None = None
    direction: str
    event_type: str
    target_url: str | None = None
    request_payload: dict[str, Any]
    response_status: int | None = None
    response_body: str | None = None
    signature_valid: bool | None = None
    status: str
    attempts: int
    error_message: str | None = None
    created_at: datetime


class OutboundWebhookTestRequest(BaseModel):
    endpoint_id: int | None = None
    url: str | None = Field(default=None, max_length=500)
    event_type: str = Field(default="lead.created", max_length=80)
    payload: dict[str, Any] = Field(default_factory=dict)
    secret: str | None = None
    auth_type: Literal["none", "bearer", "api_key", "hmac"] = "hmac"
    auth_value: str | None = None
    retry_max: int = Field(default=3, ge=1, le=5)


class ExternalRestActionRequest(BaseModel):
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"] = "POST"
    url: str = Field(..., min_length=8, max_length=500)
    headers: dict[str, str] = Field(default_factory=dict)
    body: dict[str, Any] | None = None
    auth_type: Literal["none", "bearer", "api_key"] = "none"
    auth_value: str | None = None
    timeout_seconds: float = Field(default=10.0, ge=1.0, le=30.0)
    retries: int = Field(default=2, ge=1, le=5)


# ============================================================
# Phase 6: Kafka / Event Backbone Schemas
# ============================================================

class EventPublishRequest(BaseModel):
    event_type: str = Field(..., min_length=2, max_length=100)
    payload: dict[str, Any] = Field(default_factory=dict)
    topic: str | None = Field(default=None, max_length=100)


class EventRecordResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    event_id: str
    topic: str
    event_type: str
    payload: dict[str, Any]
    status: str
    attempts: int
    last_error: str | None = None
    broker: str
    created_at: datetime
    processed_at: datetime | None = None


class DeadLetterResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    event_id: str
    topic: str
    event_type: str
    payload: dict[str, Any]
    error_message: str
    attempts: int
    resolved: bool
    created_at: datetime
    resolved_at: datetime | None = None


class EventStatsResponse(BaseModel):
    broker: str
    kafka_enabled: bool
    kafka_connected: bool
    worker_running: bool
    queue_depth: int
    topics: list[str]
    counts: dict[str, int]
    topic_counts: dict[str, int]
    dlq_unresolved: int

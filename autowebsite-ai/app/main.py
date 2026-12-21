from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import init_db
from app.routers import ai, events, leads, messaging, webhooks, workflows
from app.services.event_bus import event_bus
from app.services.seed_service import seed_initial_data
from app.services.workflow_engine import register_event_consumers


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    seed_initial_data()
    register_event_consumers()
    event_bus.start_worker()
    try:
        yield
    finally:
        event_bus.stop_worker()


app = FastAPI(
    title=settings.APP_NAME,
    description=(
        "AI-powered website generation, Leads/CRM, Workflow Automation, "
        "Email & WhatsApp Messaging, External Webhooks, and Kafka/Event Backbone service."
    ),
    version=settings.APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def home():
    return {
        "message": "Welcome to Autosite AI Service!",
        "version": settings.APP_VERSION,
        "status": "running",
        "broker": event_bus.broker_name,
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "broker": event_bus.broker_name,
        "worker_running": event_bus.worker_running,
    }


app.include_router(ai.router)
app.include_router(leads.router)
app.include_router(workflows.router)
app.include_router(messaging.router)
app.include_router(webhooks.router)
app.include_router(events.router)

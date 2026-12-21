import atexit
import json
import os
import tempfile
from pathlib import Path
from unittest.mock import patch

# Isolate tests in a temporary SQLite database and disable live Gemini/Kafka calls
_tmp_dir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
_test_db = Path(_tmp_dir.name) / "test_autosite.db"
os.environ["DATABASE_URL"] = f"sqlite:///{_test_db.as_posix()}"
os.environ["KAFKA_ENABLED"] = "false"
os.environ["EMAIL_PROVIDER"] = "simulated"
os.environ["WHATSAPP_PROVIDER"] = "simulated"
os.environ["GEMINI_API_KEY"] = ""
os.environ["WEBHOOK_SECRET"] = "test-secret-123"

from fastapi.testclient import TestClient  # noqa: E402

from app.database import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.schemas import ContentGenerationResponse  # noqa: E402
from app.services.event_bus import event_bus  # noqa: E402
from app.services.webhook_service import sign_payload  # noqa: E402


def _cleanup_test_db():
    engine.dispose()
    _tmp_dir.cleanup()


atexit.register(_cleanup_test_db)


def _make_client():
    return TestClient(app)


def test_health_and_home():
    with _make_client() as client:
        assert client.get("/").status_code == 200
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "healthy"


def test_phase1_lead_scoring_and_content_generation():
    with _make_client() as client:
        # Heuristic Hot lead score
        res = client.post(
            "/ai/score-lead",
            json={
                "name": "Maya Patel",
                "email": "maya@acme-enterprise.com",
                "phone": "+91 9876501234",
                "company": "Acme Enterprise",
                "budget": "$10,000",
                "message": "We need a demo and pricing quote urgently to launch next week.",
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert 70 <= data["score"] <= 100
        assert data["classification"] == "Hot"

        # AI content generation endpoint (mocked Gemini)
        mocked = ContentGenerationResponse(
            content_type="hero_copy",
            headline="Launch Faster with AI",
            body="Create stunning websites in minutes with zero coding.",
            call_to_action="Start Free",
            variants=["Build Better Sites", "AI Web Studio"],
        )
        with patch("app.routers.ai.generate_marketing_content", return_value=mocked):
            content_res = client.post(
                "/ai/generate-content",
                json={
                    "content_type": "hero_copy",
                    "topic": "AI website builder launch",
                    "business_name": "Autosite",
                    "tone": "persuasive",
                },
            )
        assert content_res.status_code == 200
        assert content_res.json()["headline"] == "Launch Faster with AI"


def test_phase1_generation_job_progress():
    with _make_client() as client:
        fake_site = {
            "business_name": "Bean & Bloom",
            "tagline": "Fresh coffee daily",
            "pages": [{"page_name": "Home", "title": "Welcome", "sections": []}],
            "seo": {
                "meta_title": "Bean & Bloom Cafe",
                "meta_description": "Artisan coffee and fresh pastries.",
                "keywords": ["cafe", "coffee"],
            },
        }
        from app.schemas import WebsiteContentResponse

        with patch(
            "app.services.job_service.generate_website_content",
            return_value=WebsiteContentResponse.model_validate(fake_site),
        ):
            job_res = client.post(
                "/jobs/generate-site",
                json={
                    "business_name": "Bean & Bloom",
                    "business_description": "Artisan specialty coffee shop and bakery.",
                    "business_category": "Food & Hospitality",
                },
            )
        assert job_res.status_code == 202
        job_id = job_res.json()["job_id"]

        status_res = client.get(f"/jobs/{job_id}")
        assert status_res.status_code == 200
        job_data = status_res.json()
        assert job_data["status"] == "completed"
        assert job_data["progress"] == 100
        assert job_data["result_payload"]["website"]["business_name"] == "Bean & Bloom"


def test_phase2_leads_crud_search_public_capture_and_activities():
    with _make_client() as client:
        # Create lead
        create = client.post(
            "/leads",
            json={
                "name": "Karan Mehta",
                "email": "karan@growthco.io",
                "phone": "+91 9998887776",
                "company": "GrowthCo",
                "budget": "$3,000",
                "message": "Interested in pricing and demo ASAP.",
                "auto_score": True,
            },
        )
        assert create.status_code == 201
        lead = create.json()
        lead_id = lead["id"]
        assert lead["classification"] == "Hot"
        assert lead["score"] >= 70

        # Search & filter
        listing = client.get("/leads", params={"search": "GrowthCo", "classification": "Hot"})
        assert listing.status_code == 200
        assert any(item["id"] == lead_id for item in listing.json()["items"])

        # Update status & assignee
        patch_res = client.patch(
            f"/leads/{lead_id}",
            json={"status": "Qualified", "assigned_to": "Neha"},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["status"] == "Qualified"
        assert patch_res.json()["assigned_to"] == "Neha"

        # Add manual activity note
        act_res = client.post(
            f"/leads/{lead_id}/activities",
            json={"activity_type": "note", "description": "Called client, very keen."},
        )
        assert act_res.status_code == 201

        acts = client.get(f"/leads/{lead_id}/activities")
        assert acts.status_code == 200
        assert len(acts.json()) >= 3

        # Public capture endpoint
        pub = client.post(
            "/public/leads",
            json={
                "name": "Visitor One",
                "email": "visitor1@gmail.com",
                "website_name": "Demo Bakery",
                "message": "Hi",
            },
        )
        assert pub.status_code == 201
        assert pub.json()["source"] == "public_website"

        # Delete lead
        assert client.delete(f"/leads/{lead_id}").status_code == 200
        assert client.get(f"/leads/{lead_id}").status_code == 404


def test_phase3_workflows_branching_and_logs():
    with _make_client() as client:
        wf_res = client.post(
            "/workflows",
            json={
                "name": "Qualification Branch Test",
                "description": "Branch YES/NO on score >= 50",
                "category": "Leads",
                "status": "Paused",
                "trigger_event": "lead.created",
                "conditions": [{"field": "score", "operator": "gte", "value": 50}],
                "actions": [
                    {
                        "name": "Email Qualified",
                        "type": "send_email",
                        "branch": "yes",
                        "config": {"subject": "Welcome {{name}}", "body": "Hi {{name}}!"},
                    },
                    {
                        "name": "Nurture Cold",
                        "type": "add_to_nurturing",
                        "branch": "no",
                        "config": {"note": "Nurture later"},
                    },
                ],
            },
        )
        assert wf_res.status_code == 201
        wf_id = wf_res.json()["id"]

        # Activate & pause
        assert client.post(f"/workflows/{wf_id}/activate").json()["status"] == "Active"
        assert client.post(f"/workflows/{wf_id}/pause").json()["status"] == "Paused"

        # Execute YES branch
        run_yes = client.post(
            f"/workflows/{wf_id}/execute",
            json={
                "force": True,
                "payload": {"name": "Alice", "email": "alice@example.com", "score": 80},
            },
        )
        assert run_yes.status_code == 200
        run_data = run_yes.json()
        assert run_data["condition_result"] is True
        assert run_data["status"] == "completed"
        step_statuses = {s["step"]: s["status"] for s in run_data["steps_log"]}
        assert step_statuses["Email Qualified"] == "completed"
        assert step_statuses["Nurture Cold"] == "skipped"

        # Fetch runs
        runs = client.get(f"/workflows/{wf_id}/runs")
        assert runs.status_code == 200
        assert len(runs.json()) == 1

        # Cleanup
        assert client.delete(f"/workflows/{wf_id}").status_code == 200


def test_phase4_messaging_templates_and_delivery():
    with _make_client() as client:
        status = client.get("/messaging/status")
        assert status.status_code == 200
        assert status.json()["email"]["mode"] == "simulated"

        # Create custom template
        tpl = client.post(
            "/messaging/templates",
            json={
                "name": "Test Promo Email",
                "channel": "email",
                "subject": "Special offer for {{name}}",
                "body": "Hello {{name}}, welcome to {{company}}!",
                "variables": ["name", "company"],
            },
        )
        assert tpl.status_code == 201

        email_res = client.post(
            "/messaging/email/send",
            json={
                "to_email": "buyer@example.com",
                "template_name": "Test Promo Email",
                "variables": {"name": "Riya", "company": "Riya Studio"},
            },
        )
        assert email_res.status_code == 200
        assert email_res.json()["status"] == "simulated"
        assert "Riya Studio" in email_res.json()["body"]

        wa_res = client.post(
            "/messaging/whatsapp/send",
            json={
                "to_phone": "+919876543210",
                "template_name": "Welcome Lead WhatsApp",
                "variables": {"name": "Riya", "website_name": "Riya Site"},
            },
        )
        assert wa_res.status_code == 200
        assert wa_res.json()["status"] == "simulated"

        logs = client.get("/messaging/logs")
        assert logs.status_code == 200
        assert len(logs.json()) >= 2


def test_phase5_webhooks_hmac_verification():
    with _make_client() as client:
        ep = client.post(
            "/webhooks/endpoints",
            json={
                "name": "Partner Inbound Hook",
                "direction": "inbound",
                "endpoint_key": "partner-hook-test",
                "auth_type": "hmac",
                "secret": "my-hook-secret",
                "events": ["webhook.received"],
            },
        )
        assert ep.status_code == 201

        body_bytes = json.dumps({"event": "external.lead", "email": "ext@co.com"}).encode("utf-8")

        # Invalid signature rejected with 401
        bad = client.post(
            "/webhooks/inbound/partner-hook-test",
            content=body_bytes,
            headers={"Content-Type": "application/json", "X-Autosite-Signature": "sha256=bad"},
        )
        assert bad.status_code == 401

        # Valid signature accepted
        sig = sign_payload(body_bytes, "my-hook-secret")
        good = client.post(
            "/webhooks/inbound/partner-hook-test",
            content=body_bytes,
            headers={"Content-Type": "application/json", "X-Autosite-Signature": sig},
        )
        assert good.status_code == 200
        assert good.json()["signature_valid"] is True

        logs = client.get("/webhooks/logs", params={"direction": "inbound"})
        assert logs.status_code == 200
        assert len(logs.json()) >= 2


def test_phase6_events_dlq_and_replay():
    with _make_client() as client:
        # Check topics & stats
        topics = client.get("/events/topics")
        assert topics.status_code == 200
        assert "autosite.leads" in topics.json()["topics"]

        # Register a failing handler temporarily to exercise retry -> DLQ -> replay
        should_fail = {"flag": True}

        def flaky_handler(event_type, _payload, _event_id):
            if event_type == "test.dlq" and should_fail["flag"]:
                raise RuntimeError("Simulated consumer failure")

        event_bus.subscribe("test.dlq", flaky_handler)
        event_bus.publish("test.dlq", {"sample": 1}, sync=True)

        dlq_res = client.get("/events/dlq", params={"unresolved_only": True})
        assert dlq_res.status_code == 200
        dlq_items = [i for i in dlq_res.json() if i["event_type"] == "test.dlq"]
        assert len(dlq_items) >= 1

        # Fix handler and replay DLQ event
        should_fail["flag"] = False
        replay_res = client.post(f"/events/dlq/{dlq_items[0]['id']}/replay")
        assert replay_res.status_code == 200
        assert replay_res.json()["status"] == "replayed"

        stats = client.get("/events/stats")
        assert stats.status_code == 200
        assert stats.json()["counts"]["total"] >= 1

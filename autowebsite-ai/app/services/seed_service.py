from app.database import SessionLocal
from app.models import Lead, LeadActivity, MessageTemplate, Workflow


def seed_initial_data() -> None:
    """Idempotently seed starter templates, sample workflows, and sample leads on first run."""
    db = SessionLocal()
    try:
        # 1. Seed Message Templates
        if db.query(MessageTemplate).count() == 0:
            templates = [
                MessageTemplate(
                    name="Welcome Lead Email",
                    channel="email",
                    subject="Welcome to Autosite, {{name}}!",
                    body=(
                        "Hi {{name}},\n\n"
                        "Thank you for reaching out from {{company}}. We received your inquiry "
                        "and a team member will follow up shortly.\n\n"
                        "Best regards,\nThe Autosite Team"
                    ),
                    variables=["name", "company", "email"],
                    is_default=True,
                ),
                MessageTemplate(
                    name="Qualified Lead Follow-Up",
                    channel="email",
                    subject="Let's schedule your demo, {{name}}",
                    body=(
                        "Hi {{name}},\n\n"
                        "Your inquiry stood out as a great fit! Would you like to book a quick "
                        "15-minute walkthrough this week?\n\n"
                        "Best,\nAutosite Sales"
                    ),
                    variables=["name", "company", "score"],
                    is_default=False,
                ),
                MessageTemplate(
                    name="Nurturing Drip Email",
                    channel="email",
                    subject="Tips to grow your website with AI",
                    body=(
                        "Hi {{name}},\n\n"
                        "Here are 3 quick ways businesses launch faster with Autosite AI.\n\n"
                        "Reply anytime if you'd like a personalized demo."
                    ),
                    variables=["name"],
                    is_default=False,
                ),
                MessageTemplate(
                    name="Welcome Lead WhatsApp",
                    channel="whatsapp",
                    subject=None,
                    body="Hi {{name}}! Thanks for contacting us via {{website_name}}. Our team will reply shortly.",
                    variables=["name", "website_name"],
                    is_default=True,
                ),
                MessageTemplate(
                    name="Hot Lead Alert WhatsApp",
                    channel="whatsapp",
                    subject=None,
                    body="Hot Lead Alert: {{name}} ({{company}}) scored {{score}}/100! Reach out ASAP.",
                    variables=["name", "company", "score"],
                    is_default=False,
                ),
            ]
            db.add_all(templates)
            db.commit()

        # 2. Seed Starter Workflows
        if db.query(Workflow).count() == 0:
            workflows = [
                Workflow(
                    name="New Lead Welcome & Qualification",
                    description="Score new leads, email hot/qualified leads a follow-up, and nurture cold leads.",
                    category="Leads",
                    status="Active",
                    trigger_event="lead.created",
                    trigger_config={},
                    conditions=[{"field": "lead.score", "operator": "gte", "value": 40}],
                    actions=[
                        {
                            "id": "step_1",
                            "name": "Send Welcome Email",
                            "type": "send_email",
                            "branch": "yes",
                            "config": {"template_name": "Welcome Lead Email"},
                        },
                        {
                            "id": "step_2",
                            "name": "Add to Nurturing List",
                            "type": "add_to_nurturing",
                            "branch": "no",
                            "config": {"note": "Auto-added to nurturing list (score below 40)."},
                        },
                    ],
                    runs_count=0,
                ),
                Workflow(
                    name="Hot Lead WhatsApp Follow-Up",
                    description="Automatically notify Hot leads (score >= 70) on WhatsApp and mark as Contacted.",
                    category="Messaging",
                    status="Active",
                    trigger_event="lead.scored",
                    trigger_config={},
                    conditions=[{"field": "classification", "operator": "equals", "value": "Hot"}],
                    actions=[
                        {
                            "id": "step_1",
                            "name": "Send Follow-Up Email",
                            "type": "send_email",
                            "branch": "yes",
                            "config": {"template_name": "Qualified Lead Follow-Up"},
                        },
                        {
                            "id": "step_2",
                            "name": "Mark Lead Contacted",
                            "type": "update_lead_status",
                            "branch": "yes",
                            "config": {"status": "Contacted"},
                        },
                    ],
                    runs_count=0,
                ),
                Workflow(
                    name="External CRM Sync (Paused)",
                    description="Send newly created lead payloads to an external webhook such as Zapier or n8n.",
                    category="Integrations",
                    status="Paused",
                    trigger_event="lead.created",
                    trigger_config={},
                    conditions=[],
                    actions=[
                        {
                            "id": "step_1",
                            "name": "Send Outbound Webhook",
                            "type": "send_webhook",
                            "branch": "always",
                            "config": {"url": "https://example.com/webhook/autosite"},
                        }
                    ],
                    runs_count=0,
                ),
            ]
            db.add_all(workflows)
            db.commit()

        # 3. Seed Starter Leads (only if table is empty)
        if db.query(Lead).count() == 0:
            starter_leads = [
                Lead(
                    name="Rahul Sharma",
                    email="rahul@techsolutions.io",
                    phone="+91 9876543210",
                    company="Tech Solutions",
                    source="public_website",
                    website_name="Autosite Demo",
                    message="Looking for a demo and enterprise pricing quote urgently.",
                    status="New",
                    assigned_to="Aarav",
                    budget="$5,000+",
                    score=82,
                    classification="Hot",
                    score_reason="Business email domain (+20); Company provided (+15); Phone provided (+10); Budget disclosed (+15); High-intent keywords",
                    tags=["enterprise"],
                ),
                Lead(
                    name="Priya Verma",
                    email="priya@creativestudio.co",
                    phone="+91 9876543211",
                    company="Creative Studio",
                    source="manual",
                    website_name="Portfolio Site",
                    message="Interested in AI SEO tools for our agency clients.",
                    status="Qualified",
                    assigned_to="Meera",
                    budget="$1,500",
                    score=62,
                    classification="Warm",
                    score_reason="Business email domain (+20); Company provided (+15); Phone provided (+10); Detailed inquiry (+5)",
                    tags=["agency"],
                ),
                Lead(
                    name="Aman Gupta",
                    email="aman@digitalagency.in",
                    phone="+91 9876543212",
                    company="Digital Agency",
                    source="public_website",
                    website_name="Agency Landing",
                    message="Ready to launch 10 websites this quarter.",
                    status="Converted",
                    assigned_to="Aarav",
                    budget="$8,000",
                    score=92,
                    classification="Hot",
                    score_reason="Converted customer with high-intent launch message",
                    tags=["vip"],
                ),
                Lead(
                    name="Sneha Singh",
                    email="sneha@gmail.com",
                    phone=None,
                    company="Design Hub",
                    source="public_website",
                    website_name="Design Hub",
                    message="Just browsing options.",
                    status="New",
                    assigned_to=None,
                    budget=None,
                    score=35,
                    classification="Cold",
                    score_reason="Personal email (+5); Company provided (+15); Minimal intent",
                    tags=["nurturing"],
                ),
            ]
            db.add_all(starter_leads)
            db.flush()
            for lead in starter_leads:
                db.add(
                    LeadActivity(
                        lead_id=lead.id,
                        activity_type="created",
                        description=f"Seeded lead created from {lead.source}",
                        metadata_json={"source": lead.source},
                        created_by="seed",
                    )
                )
            db.commit()
    finally:
        db.close()

import logging
from typing import Any

from app.database import SessionLocal
from app.models import Lead, Workflow, WorkflowRun, utcnow
from app.services.event_bus import event_bus
from app.services.lead_service import log_lead_activity, score_and_update_lead
from app.services.messaging_service import send_email, send_whatsapp
from app.services.webhook_service import (
    dispatch_event_to_outbound_webhooks,
    execute_http_action,
    send_outbound_webhook,
)

logger = logging.getLogger("autosite.workflows")


def _extract_field(payload: dict[str, Any], field_path: str) -> Any:
    current: Any = payload
    for part in field_path.split("."):
        if isinstance(current, dict) and part in current:
            current = current[part]
        else:
            return None
    return current


def evaluate_condition(condition: dict[str, Any], payload: dict[str, Any]) -> bool:
    field = condition.get("field", "")
    op = condition.get("operator", "equals")
    expected = condition.get("value")
    actual = _extract_field(payload, field)

    if op == "exists":
        return actual is not None and actual != ""
    if op == "equals":
        if isinstance(actual, str) and isinstance(expected, str):
            return actual.strip().lower() == expected.strip().lower()
        return actual == expected
    if op == "not_equals":
        if isinstance(actual, str) and isinstance(expected, str):
            return actual.strip().lower() != expected.strip().lower()
        return actual != expected
    if op == "contains":
        return expected is not None and actual is not None and str(expected).lower() in str(actual).lower()
    if op == "in":
        if isinstance(expected, list):
            return actual in expected
        if isinstance(expected, str):
            return str(actual) in [item.strip() for item in expected.split(",")]
        return False
    if op in {"gt", "gte", "lt", "lte"}:
        try:
            a_num = float(actual)
            e_num = float(expected)
        except (TypeError, ValueError):
            return False
        if op == "gt":
            return a_num > e_num
        if op == "gte":
            return a_num >= e_num
        if op == "lt":
            return a_num < e_num
        if op == "lte":
            return a_num <= e_num
    return False


def evaluate_conditions(conditions: list[dict[str, Any]], payload: dict[str, Any]) -> bool:
    if not conditions:
        return True
    return all(evaluate_condition(cond, payload) for cond in conditions)


def _execute_action(
    db,
    action: dict[str, Any],
    payload: dict[str, Any],
    workflow_run_id: int,
) -> dict[str, Any]:
    action_type = action.get("type")
    config = action.get("config") or {}
    lead_data = payload.get("lead") if isinstance(payload.get("lead"), dict) else {}
    lead_id = payload.get("lead_id") or lead_data.get("id")
    template_vars = {**payload, **lead_data}

    if action_type == "send_email":
        to_email = config.get("to") or lead_data.get("email") or payload.get("email")
        if not to_email:
            raise ValueError("send_email requires a recipient email in config.to or payload.lead.email")
        log = send_email(
            to_email=to_email,
            subject=config.get("subject"),
            body=config.get("body"),
            template_id=config.get("template_id"),
            template_name=config.get("template_name"),
            variables=template_vars,
            lead_id=lead_id,
            workflow_run_id=workflow_run_id,
            emit_event=False,
        )
        return {"message_log_id": log.id, "recipient": to_email, "status": log.status, "provider": log.provider}

    if action_type == "send_whatsapp":
        to_phone = config.get("to") or lead_data.get("phone") or payload.get("phone")
        if not to_phone:
            raise ValueError("send_whatsapp requires a recipient phone in config.to or payload.lead.phone")
        log = send_whatsapp(
            to_phone=to_phone,
            body=config.get("body"),
            template_id=config.get("template_id"),
            template_name=config.get("template_name"),
            variables=template_vars,
            lead_id=lead_id,
            workflow_run_id=workflow_run_id,
            emit_event=False,
        )
        return {"message_log_id": log.id, "recipient": to_phone, "status": log.status, "provider": log.provider}

    if action_type == "score_lead":
        if not lead_id:
            raise ValueError("score_lead requires lead_id in payload")
        lead = db.query(Lead).filter(Lead.id == lead_id).first()
        if not lead:
            raise ValueError(f"Lead {lead_id} not found")
        score_res = score_and_update_lead(db, lead, prefer_ai=bool(config.get("prefer_ai", True)), emit_event=False)
        return score_res

    if action_type == "update_lead_status":
        if not lead_id:
            raise ValueError("update_lead_status requires lead_id in payload")
        new_status = config.get("status", "Contacted")
        lead = db.query(Lead).filter(Lead.id == lead_id).first()
        if not lead:
            raise ValueError(f"Lead {lead_id} not found")
        old_status = lead.status
        lead.status = new_status
        log_lead_activity(
            db,
            lead.id,
            "status_changed",
            f"Workflow changed status from {old_status} to {new_status}",
            metadata_json={"old_status": old_status, "new_status": new_status, "workflow_run_id": workflow_run_id},
            created_by="workflow_engine",
        )
        return {"lead_id": lead.id, "old_status": old_status, "new_status": new_status}

    if action_type == "assign_lead":
        if not lead_id:
            raise ValueError("assign_lead requires lead_id in payload")
        assignee = config.get("assigned_to", "Sales Team")
        lead = db.query(Lead).filter(Lead.id == lead_id).first()
        if not lead:
            raise ValueError(f"Lead {lead_id} not found")
        lead.assigned_to = assignee
        log_lead_activity(
            db,
            lead.id,
            "assigned",
            f"Workflow assigned lead to {assignee}",
            metadata_json={"assigned_to": assignee, "workflow_run_id": workflow_run_id},
            created_by="workflow_engine",
        )
        return {"lead_id": lead.id, "assigned_to": assignee}

    if action_type in {"add_lead_note", "add_to_nurturing"}:
        if not lead_id:
            raise ValueError(f"{action_type} requires lead_id in payload")
        lead = db.query(Lead).filter(Lead.id == lead_id).first()
        if not lead:
            raise ValueError(f"Lead {lead_id} not found")
        note_text = config.get("note") or (
            "Added to automated nurturing list." if action_type == "add_to_nurturing" else "Workflow note added."
        )
        if action_type == "add_to_nurturing":
            tags = list(lead.tags or [])
            if "nurturing" not in tags:
                tags.append("nurturing")
                lead.tags = tags
        existing_notes = (lead.notes or "").strip()
        lead.notes = f"{existing_notes}\n{note_text}".strip() if existing_notes else note_text
        log_lead_activity(
            db,
            lead.id,
            "workflow",
            note_text,
            metadata_json={"action_type": action_type, "workflow_run_id": workflow_run_id},
            created_by="workflow_engine",
        )
        return {"lead_id": lead.id, "note": note_text, "tags": lead.tags}

    if action_type in {"send_webhook", "slack_notify"}:
        url = config.get("url")
        if not url:
            raise ValueError(f"{action_type} requires config.url")
        outbound_payload = payload
        if action_type == "slack_notify":
            outbound_payload = {
                "text": config.get("message") or f"Autosite workflow triggered for {lead_data.get('name', 'event')}",
                "data": payload,
            }
        log = send_outbound_webhook(
            url=url,
            event_type=action_type,
            payload=outbound_payload,
            secret=config.get("secret"),
            auth_type=config.get("auth_type", "none" if action_type == "slack_notify" else "hmac"),
            auth_value=config.get("auth_value"),
            retry_max=int(config.get("retry_max", 2)),
            emit_event=False,
        )
        return {"webhook_log_id": log.id, "status": log.status, "response_status": log.response_status}

    if action_type == "http_request":
        url = config.get("url")
        if not url:
            raise ValueError("http_request requires config.url")
        return execute_http_action(
            method=config.get("method", "POST"),
            url=url,
            headers=config.get("headers"),
            body=config.get("body") or payload,
            auth_type=config.get("auth_type", "none"),
            auth_value=config.get("auth_value"),
            retries=int(config.get("retries", 2)),
        )

    raise ValueError(f"Unsupported action type: {action_type}")


def execute_workflow(
    workflow_id: int,
    trigger_event: str,
    payload: dict[str, Any],
    *,
    force: bool = False,
) -> WorkflowRun | None:
    db = SessionLocal()
    try:
        wf = db.query(Workflow).filter(Workflow.id == workflow_id).first()
        if not wf:
            return None
        if not force and wf.status != "Active":
            return None

        run = WorkflowRun(
            workflow_id=wf.id,
            trigger_event=trigger_event,
            trigger_payload=payload,
            status="running",
            steps_log=[],
            started_at=utcnow(),
        )
        db.add(run)
        db.commit()
        db.refresh(run)

        event_bus.publish(
            "workflow.triggered",
            {
                "workflow_id": wf.id,
                "workflow_name": wf.name,
                "run_id": run.id,
                "trigger_event": trigger_event,
            },
            sync=False,
        ) if trigger_event not in {"workflow.triggered", "workflow.completed", "workflow.failed"} else None

        steps_log: list[dict[str, Any]] = []
        has_error = False
        first_error: str | None = None

        conditions = wf.conditions or []
        condition_passed = evaluate_conditions(conditions, payload)
        run.condition_result = condition_passed
        steps_log.append(
            {
                "step": "condition_check",
                "branch": "condition",
                "status": "passed" if condition_passed else "false_branch",
                "result": condition_passed,
                "conditions_count": len(conditions),
            }
        )

        actions = wf.actions or []
        for idx, action in enumerate(actions):
            branch = action.get("branch", "always")
            if branch == "yes" and not condition_passed:
                steps_log.append(
                    {
                        "step": action.get("name") or action.get("type") or f"step_{idx + 1}",
                        "type": action.get("type"),
                        "branch": branch,
                        "status": "skipped",
                        "reason": "Condition evaluated to false",
                    }
                )
                continue
            if branch == "no" and condition_passed:
                steps_log.append(
                    {
                        "step": action.get("name") or action.get("type") or f"step_{idx + 1}",
                        "type": action.get("type"),
                        "branch": branch,
                        "status": "skipped",
                        "reason": "Condition evaluated to true",
                    }
                )
                continue

            try:
                output = _execute_action(db, action, payload, run.id)
                steps_log.append(
                    {
                        "step": action.get("name") or action.get("type") or f"step_{idx + 1}",
                        "type": action.get("type"),
                        "branch": branch,
                        "status": "completed",
                        "output": output,
                    }
                )
            except Exception as exc:
                has_error = True
                err_str = str(exc)
                if not first_error:
                    first_error = err_str
                steps_log.append(
                    {
                        "step": action.get("name") or action.get("type") or f"step_{idx + 1}",
                        "type": action.get("type"),
                        "branch": branch,
                        "status": "failed",
                        "error": err_str,
                    }
                )

        run.steps_log = steps_log
        run.status = "failed" if has_error else "completed"
        run.error_message = first_error
        run.completed_at = utcnow()
        wf.runs_count = (wf.runs_count or 0) + 1
        wf.last_run_at = run.completed_at
        db.commit()
        db.refresh(run)
        return run
    finally:
        db.close()


_NON_RECURSIVE_EVENTS = {
    "workflow.triggered",
    "workflow.completed",
    "workflow.failed",
    "webhook.sent",
    "email.sent",
    "whatsapp.sent",
}


def handle_bus_event(event_type: str, payload: dict[str, Any], _event_id: str) -> None:
    """Event consumer that triggers active workflows and outbound webhooks."""
    if event_type in _NON_RECURSIVE_EVENTS:
        return

    # 1. Trigger matching active workflows
    db = SessionLocal()
    try:
        workflows = (
            db.query(Workflow)
            .filter(
                Workflow.status == "Active",
                Workflow.trigger_event == event_type,
            )
            .all()
        )
        wf_ids = [wf.id for wf in workflows]
    finally:
        db.close()

    for wf_id in wf_ids:
        execute_workflow(wf_id, event_type, payload, force=False)

    # 2. Fan out to active outbound webhook endpoints
    dispatch_event_to_outbound_webhooks(event_type, payload)


def register_event_consumers() -> None:
    event_bus.subscribe("*", handle_bus_event)

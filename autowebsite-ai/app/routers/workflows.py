from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Workflow, WorkflowRun
from app.schemas import (
    WorkflowCreate,
    WorkflowExecuteRequest,
    WorkflowResponse,
    WorkflowRunResponse,
    WorkflowUpdate,
)
from app.services.workflow_engine import execute_workflow

router = APIRouter(tags=["Workflow Automation"])


@router.get("/workflows", response_model=list[WorkflowResponse])
def list_workflows(
    status: str | None = Query(default=None),
    trigger_event: str | None = Query(default=None),
    search: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(Workflow)
    if status and status != "All":
        query = query.filter(Workflow.status == status)
    if trigger_event:
        query = query.filter(Workflow.trigger_event == trigger_event)
    if search and search.strip():
        query = query.filter(Workflow.name.ilike(f"%{search.strip()}%"))
    return query.order_by(Workflow.created_at.desc()).all()


@router.post("/workflows", response_model=WorkflowResponse, status_code=201)
def create_workflow(payload: WorkflowCreate, db: Session = Depends(get_db)):
    wf = Workflow(
        name=payload.name.strip(),
        description=payload.description.strip(),
        category=payload.category.strip() or "Custom",
        status=payload.status,
        trigger_event=payload.trigger_event.strip(),
        trigger_config=payload.trigger_config,
        conditions=[c.model_dump() for c in payload.conditions],
        actions=[a.model_dump() for a in payload.actions],
    )
    db.add(wf)
    db.commit()
    db.refresh(wf)
    return wf


@router.get("/workflows/{workflow_id}", response_model=WorkflowResponse)
def get_workflow(workflow_id: int, db: Session = Depends(get_db)):
    wf = db.query(Workflow).filter(Workflow.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    return wf


@router.patch("/workflows/{workflow_id}", response_model=WorkflowResponse)
def update_workflow(workflow_id: int, payload: WorkflowUpdate, db: Session = Depends(get_db)):
    wf = db.query(Workflow).filter(Workflow.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    updates = payload.model_dump(exclude_unset=True)
    if "conditions" in updates and updates["conditions"] is not None:
        wf.conditions = [c.model_dump() if hasattr(c, "model_dump") else c for c in payload.conditions or []]
        updates.pop("conditions")
    if "actions" in updates and updates["actions"] is not None:
        wf.actions = [a.model_dump() if hasattr(a, "model_dump") else a for a in payload.actions or []]
        updates.pop("actions")

    for key, value in updates.items():
        setattr(wf, key, value)

    db.commit()
    db.refresh(wf)
    return wf


@router.delete("/workflows/{workflow_id}")
def delete_workflow(workflow_id: int, db: Session = Depends(get_db)):
    wf = db.query(Workflow).filter(Workflow.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    db.delete(wf)
    db.commit()
    return {"status": "deleted", "id": workflow_id}


@router.post("/workflows/{workflow_id}/activate", response_model=WorkflowResponse)
def activate_workflow(workflow_id: int, db: Session = Depends(get_db)):
    wf = db.query(Workflow).filter(Workflow.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    wf.status = "Active"
    db.commit()
    db.refresh(wf)
    return wf


@router.post("/workflows/{workflow_id}/pause", response_model=WorkflowResponse)
def pause_workflow(workflow_id: int, db: Session = Depends(get_db)):
    wf = db.query(Workflow).filter(Workflow.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    wf.status = "Paused"
    db.commit()
    db.refresh(wf)
    return wf


@router.post("/workflows/{workflow_id}/execute", response_model=WorkflowRunResponse)
def manual_execute_workflow(
    workflow_id: int,
    request: WorkflowExecuteRequest,
    db: Session = Depends(get_db),
):
    wf = db.query(Workflow).filter(Workflow.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    run = execute_workflow(
        workflow_id=wf.id,
        trigger_event=wf.trigger_event,
        payload=request.payload,
        force=request.force,
    )
    if not run:
        raise HTTPException(status_code=409, detail="Workflow is paused and force=false.")
    return run


@router.get("/workflows/{workflow_id}/runs", response_model=list[WorkflowRunResponse])
def get_workflow_runs(
    workflow_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    wf = db.query(Workflow).filter(Workflow.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    return (
        db.query(WorkflowRun)
        .filter(WorkflowRun.workflow_id == workflow_id)
        .order_by(WorkflowRun.started_at.desc())
        .limit(limit)
        .all()
    )


@router.get("/workflow-runs", response_model=list[WorkflowRunResponse])
def list_all_workflow_runs(
    status: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    query = db.query(WorkflowRun)
    if status and status != "All":
        query = query.filter(WorkflowRun.status == status)
    return query.order_by(WorkflowRun.started_at.desc()).limit(limit).all()

import { useCallback, useEffect, useState } from "react";
import {
  Workflow,
  Plus,
  Search,
  Play,
  Pause,
  Trash2,
  Clock,
  Zap,
  CheckCircle,
  Activity,
  X,
} from "lucide-react";
import { api } from "../lib/api";

function Workflows({ onRefresh = () => {} }) {
  const [workflows, setWorkflows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [triggerType, setTriggerType] = useState("lead.created");

  const loadWorkflows = useCallback((signal) => {
    return api.getWorkflows({ signal })
      .then((list) => {
        setWorkflows(Array.isArray(list) ? list : []);
        setError("");
      })
      .catch((err) => {
        if (err?.code !== "ABORTED") setError(err.message || "Could not load workflows");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadWorkflows(controller.signal);
    return () => controller.abort();
  }, [loadWorkflows]);

  useEffect(() => {
    if (!showModal && !deleteTarget) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") { setShowModal(false); setDeleteTarget(null); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showModal, deleteTarget]);

  const createWorkflow = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy("create");
    setError("");
    try {
      await api.createWorkflow({
        name: newName.trim(),
        description: newDescription.trim() || "Automation workflow.",
        triggerType,
      });
      setNewName("");
      setNewDescription("");
      setShowModal(false);
      await loadWorkflows();
      onRefresh();
    } catch (err) {
      setError(err.message || "Could not create workflow");
    } finally {
      setBusy("");
    }
  };

  const toggleWorkflow = async (workflow) => {
    setBusy(workflow.id);
    setError("");
    try {
      const nextStatus = workflow.status === "Active" ? "Paused" : "Active";
      const updated = await api.updateWorkflow(workflow.id, { status: nextStatus });
      setWorkflows((prev) => prev.map((w) => (w.id === workflow.id ? updated : w)));
      onRefresh();
    } catch (err) {
      setError(err.message || "Could not update workflow");
    } finally {
      setBusy("");
    }
  };

  const runNow = async (workflow) => {
    setBusy(workflow.id);
    setError("");
    try {
      const updated = await api.runWorkflow(workflow.id);
      setWorkflows((prev) => prev.map((w) => (w.id === workflow.id ? updated : w)));
      onRefresh();
    } catch (err) {
      setError(err.message || "Could not run workflow");
    } finally {
      setBusy("");
    }
  };

  const confirmDelete = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    setBusy(target.id);
    setError("");
    try {
      await api.deleteWorkflow(target.id);
      await loadWorkflows();
      onRefresh();
    } catch (err) {
      setError(err.message || "Could not delete workflow");
    } finally {
      setBusy("");
    }
  };

  const filteredWorkflows = workflows.filter((workflow) =>
    (workflow.name || "").toLowerCase().includes(search.toLowerCase())
  );
  const activeCount = workflows.filter((workflow) => workflow.status === "Active").length;
  const totalRuns = workflows.reduce((total, workflow) => total + (workflow.runs || 0), 0);

  return (
    <div className="workflow-page">
      <div className="workflow-header">
        <div>
          <span className="eyebrow">
            <Zap size={15} aria-hidden="true" />
            AUTOMATION CENTER
          </span>
          <h1>Workflow Automation</h1>
          <p>Active workflows run automatically when leads are captured or sites are published.</p>
        </div>
        <button type="button" className="create-workflow-btn" onClick={() => setShowModal(true)}>
          <Plus size={18} aria-hidden="true" />
          Create Workflow
        </button>
      </div>

      {error && <p className="meta-counter login-error" role="alert" style={{ marginBottom: 14 }}>{error}</p>}

      <div className="workflow-stats">
        <div className="workflow-stat-card"><Activity size={22} aria-hidden="true" /><span>Total Workflows</span><h2>{workflows.length}</h2></div>
        <div className="workflow-stat-card"><CheckCircle size={22} aria-hidden="true" /><span>Active Workflows</span><h2>{activeCount}</h2></div>
        <div className="workflow-stat-card"><Zap size={22} aria-hidden="true" /><span>Total Runs</span><h2>{totalRuns}</h2></div>
        <div className="workflow-stat-card"><Clock size={22} aria-hidden="true" /><span>Paused Workflows</span><h2>{workflows.length - activeCount}</h2></div>
      </div>

      <div className="workflow-toolbar">
        <h2>Your Workflows</h2>
        <div className="workflow-search">
          <Search size={18} aria-hidden="true" />
          <input aria-label="Search workflows" placeholder="Search workflows..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="workflow-grid">
        {filteredWorkflows.map((workflow) => (
          <div className="workflow-card" key={workflow.id}>
            <div className="workflow-card-top">
              <div className="workflow-icon"><Workflow size={23} aria-hidden="true" /></div>
              <span className={workflow.status === "Active" ? "workflow-active" : "workflow-paused"}>{workflow.status}</span>
            </div>
            <h3>{workflow.name}</h3>
            <p>{workflow.description}</p>
            <div className="workflow-meta">
              <span>{workflow.triggerType}</span>
              <span>{workflow.runs} Runs</span>
            </div>
            <div className="workflow-card-actions">
              <button type="button" className="workflow-run-btn" disabled={busy === workflow.id} onClick={() => toggleWorkflow(workflow)}>
                {workflow.status === "Active" ? (<><Pause size={16} aria-hidden="true" />Pause</>) : (<><Play size={16} aria-hidden="true" />Activate</>)}
              </button>
              <button type="button" className="edit-btn" disabled={busy === workflow.id} onClick={() => runNow(workflow)}>
                <Zap size={15} aria-hidden="true" />Run
              </button>
              <button
                type="button"
                className="workflow-delete-btn"
                disabled={busy === workflow.id}
                onClick={() => setDeleteTarget(workflow)}
                title="Delete workflow"
                aria-label={`Delete workflow ${workflow.name}`}
              >
                <Trash2 size={17} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {!loading && filteredWorkflows.length === 0 && (
        <div className="workflow-empty">
          <Workflow size={40} aria-hidden="true" />
          <h3>No workflows yet</h3>
          <p>Create a workflow triggered on lead capture or site publish.</p>
        </div>
      )}

      {showModal && (
        <div className="workflow-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="workflow-modal" role="dialog" aria-modal="true" aria-labelledby="create-workflow-heading">
            <div className="workflow-modal-header">
              <div>
                <h2 id="create-workflow-heading">Create Workflow</h2>
                <p>Create a persisted automation workflow.</p>
              </div>
              <button type="button" aria-label="Close modal" onClick={() => setShowModal(false)}>
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={createWorkflow}>
              <label htmlFor="workflow-name">Workflow Name</label>
              <input id="workflow-name" type="text" placeholder="Notify on new lead" value={newName} onChange={(e) => setNewName(e.target.value)} required />

              <label htmlFor="workflow-trigger">Trigger Event</label>
              <select id="workflow-trigger" className="page-selector" style={{ width: "100%", marginBottom: 14 }} value={triggerType} onChange={(e) => setTriggerType(e.target.value)}>
                <option value="lead.created">lead.created (When a new lead arrives)</option>
                <option value="site.published">site.published (When a site is published)</option>
                <option value="manual">manual (Run manually)</option>
              </select>

              <label htmlFor="workflow-desc">Description</label>
              <textarea id="workflow-desc" placeholder="Describe your workflow..." value={newDescription} onChange={(e) => setNewDescription(e.target.value)} />

              <button type="submit" className="create-workflow-btn modal-create-btn" disabled={busy === "create"}>
                <Plus size={17} aria-hidden="true" />
                {busy === "create" ? "Creating…" : "Create Workflow"}
              </button>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="workflow-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setDeleteTarget(null); }}>
          <div className="workflow-modal" role="dialog" aria-modal="true" aria-labelledby="delete-workflow-heading">
            <div className="workflow-modal-header">
              <div>
                <h2 id="delete-workflow-heading">Delete Workflow</h2>
                <p>Permanently delete <strong>{deleteTarget.name}</strong>?</p>
              </div>
              <button type="button" aria-label="Close modal" onClick={() => setDeleteTarget(null)}><X size={20} aria-hidden="true" /></button>
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 18 }}>
              <button type="button" className="edit-btn" onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button type="button" className="delete-danger-btn" onClick={confirmDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Workflows;

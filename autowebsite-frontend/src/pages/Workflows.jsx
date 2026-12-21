import { useEffect, useState } from "react";

import {
  Workflow,
  Plus,
  Search,
  Play,
  Pause,
  Trash2,
  Clock,
  Zap,
  Mail,
  Users,
  Globe,
  CheckCircle,
  Activity,
  X,
} from "lucide-react";

const WF_KEY = "autosite_workflows";
const DEFAULT_WORKFLOWS = [
    {
      id: 1,
      name: "Welcome New Visitors",
      description: "Send a welcome message to new website visitors.",
      category: "Marketing",
      status: "Active",
      runs: 128,
      icon: Mail,
    },
    {
      id: 2,
      name: "New Lead Notification",
      description: "Get notified whenever a new lead is generated.",
      category: "Leads",
      status: "Active",
      runs: 86,
      icon: Users,
    },
    {
      id: 3,
      name: "Website Backup",
      description: "Schedule regular website backup reminders.",
      category: "Website",
      status: "Paused",
      runs: 24,
      icon: Globe,
    },
  ];

function Workflows() {
  const [workflows, setWorkflows] = useState(() => {
    try { return JSON.parse(localStorage.getItem(WF_KEY)) || DEFAULT_WORKFLOWS; } catch { return DEFAULT_WORKFLOWS; }
  });
  useEffect(() => { localStorage.setItem(WF_KEY, JSON.stringify(workflows)); }, [workflows]);

  const [search, setSearch] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");

  // CREATE WORKFLOW

  const createWorkflow = () => {
    if (!newName.trim()) return;

    const newWorkflow = {
      id: Date.now(),
      name: newName,
      description:
        newDescription || "Your new automation workflow.",
      category: "Custom",
      status: "Paused",
      runs: 0,
      icon: Workflow,
    };

    setWorkflows((previous) => [
      ...previous,
      newWorkflow,
    ]);

    setNewName("");
    setNewDescription("");
    setShowModal(false);
  };

  // TOGGLE WORKFLOW

  const toggleWorkflow = (id) => {
    setWorkflows((previous) =>
      previous.map((workflow) =>
        workflow.id === id
          ? {
              ...workflow,
              status:
                workflow.status === "Active"
                  ? "Paused"
                  : "Active",
            }
          : workflow
      )
    );
  };

  // DELETE WORKFLOW

  const deleteWorkflow = (id) => {
    if (!window.confirm("Delete this workflow?")) return;

    setWorkflows((previous) =>
      previous.filter((workflow) => workflow.id !== id)
    );
  };

  // SEARCH

  const filteredWorkflows = workflows.filter(
    (workflow) =>
      workflow.name.toLowerCase().includes(search.toLowerCase())
  );

  const activeCount = workflows.filter(
    (workflow) => workflow.status === "Active"
  ).length;

  const totalRuns = workflows.reduce(
    (total, workflow) => total + workflow.runs,
    0
  );

  return (
    <div className="workflow-page">

      {/* HEADER */}

      <div className="workflow-header">

        <div>
          <span className="eyebrow">
            <Zap size={15} />
            AUTOMATION CENTER
          </span>

          <h1>Workflow Automation</h1>

          <p>
            Automate repetitive tasks and manage your workflows.
          </p>
        </div>

        <button
          className="create-workflow-btn"
          onClick={() => setShowModal(true)}
        >
          <Plus size={18} />
          Create Workflow
        </button>

      </div>

      {/* STATISTICS */}

      <div className="workflow-stats">

        <div className="workflow-stat-card">
          <Activity size={22} />
          <span>Total Workflows</span>
          <h2>{workflows.length}</h2>
        </div>

        <div className="workflow-stat-card">
          <CheckCircle size={22} />
          <span>Active Workflows</span>
          <h2>{activeCount}</h2>
        </div>

        <div className="workflow-stat-card">
          <Zap size={22} />
          <span>Total Executions</span>
          <h2>{totalRuns}</h2>
        </div>

        <div className="workflow-stat-card">
          <Clock size={22} />
          <span>Paused Workflows</span>
          <h2>{workflows.length - activeCount}</h2>
        </div>

      </div>

      {/* SEARCH */}

      <div className="workflow-toolbar">

        <h2>Your Workflows</h2>

        <div className="workflow-search">
          <Search size={18} />

          <input
            placeholder="Search workflows..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

      </div>

      {/* WORKFLOW LIST */}

      <div className="workflow-grid">

        {filteredWorkflows.map((workflow) => {

          const Icon = workflow.icon;

          return (
            <div
              className="workflow-card"
              key={workflow.id}
            >

              <div className="workflow-card-top">

                <div className="workflow-icon">
                  <Icon size={23} />
                </div>

                <span
                  className={
                    workflow.status === "Active"
                      ? "workflow-active"
                      : "workflow-paused"
                  }
                >
                  {workflow.status}
                </span>

              </div>

              <h3>{workflow.name}</h3>

              <p>{workflow.description}</p>

              <div className="workflow-meta">
                <span>{workflow.category}</span>
                <span>{workflow.runs} Runs</span>
              </div>

              <div className="workflow-card-actions">

                <button
                  className="workflow-run-btn"
                  onClick={() => toggleWorkflow(workflow.id)}
                >
                  {workflow.status === "Active" ? (
                    <>
                      <Pause size={16} />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play size={16} />
                      Activate
                    </>
                  )}
                </button>

                <button
                  className="workflow-delete-btn"
                  onClick={() => deleteWorkflow(workflow.id)}
                  title="Delete workflow"
                >
                  <Trash2 size={17} />
                </button>

              </div>

            </div>
          );
        })}

      </div>

      {filteredWorkflows.length === 0 && (
        <div className="workflow-empty">
          <Workflow size={40} />
          <h3>No workflows found</h3>
          <p>Try another search or create a workflow.</p>
        </div>
      )}

      {/* CREATE WORKFLOW MODAL */}

      {showModal && (

        <div className="workflow-modal-overlay">

          <div className="workflow-modal">

            <div className="workflow-modal-header">

              <div>
                <h2>Create Workflow</h2>
                <p>Create your automation workflow.</p>
              </div>

              <button onClick={() => setShowModal(false)}>
                <X size={20} />
              </button>

            </div>

            <label>Workflow Name</label>

            <input
              type="text"
              placeholder="Enter workflow name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />

            <label>Description</label>

            <textarea
              placeholder="Describe your workflow..."
              value={newDescription}
              onChange={(e) =>
                setNewDescription(e.target.value)
              }
            />

            <button
              className="create-workflow-btn modal-create-btn"
              onClick={createWorkflow}
            >
              <Plus size={17} />
              Create Workflow
            </button>

          </div>

        </div>

      )}

    </div>
  );
}

export default Workflows;
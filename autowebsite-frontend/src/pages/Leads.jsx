import { useCallback, useEffect, useState } from "react";
import {
  Users,
  UserPlus,
  UserCheck,
  TrendingUp,
  Search,
  Plus,
  Trash2,
  X,
  Mail,
  Phone,
  Building2,
  Calendar,
} from "lucide-react";
import { api } from "../lib/api";

function formatDate(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return iso;
  }
}

function Leads({ onRefresh = () => {} }) {
  const [leads, setLeads] = useState([]);
  const [workspaceTotal, setWorkspaceTotal] = useState(0);
  const [counts, setCounts] = useState({ New: 0, Qualified: 0, Converted: 0 });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", company: "" });

  const loadLeads = useCallback((signal) => {
    return api.getLeads({ search, status: filter }, { signal })
      .then((res) => {
        setLeads(Array.isArray(res?.items) ? res.items : []);
        setWorkspaceTotal(Number(res?.workspaceTotal ?? res?.total ?? 0));
        if (res?.counts) setCounts(res.counts);
        setError("");
      })
      .catch((err) => {
        if (err?.code !== "ABORTED") setError(err.message || "Could not load leads");
      })
      .finally(() => setLoading(false));
  }, [search, filter]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => loadLeads(controller.signal), 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadLeads]);

  useEffect(() => {
    if (!showModal) return undefined;
    const onKeyDown = (e) => { if (e.key === "Escape") setShowModal(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showModal]);

  const addLead = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim()) return;
    setBusy("create");
    setError("");
    try {
      await api.createLead({
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        company: form.company.trim(),
      });
      setForm({ name: "", email: "", phone: "", company: "" });
      setShowModal(false);
      await loadLeads();
      onRefresh();
    } catch (err) {
      setError(err.message || "Could not create lead");
    } finally {
      setBusy("");
    }
  };

  const deleteLead = async (id) => {
    setBusy(id);
    setError("");
    try {
      await api.deleteLead(id);
      await loadLeads();
      onRefresh();
    } catch (err) {
      setError(err.message || "Could not delete lead");
    } finally {
      setBusy("");
    }
  };

  const updateStatus = async (id, status) => {
    setBusy(id);
    setError("");
    try {
      const updated = await api.updateLead(id, { status });
      setLeads((prev) => prev.map((l) => (l.id === id ? updated : l)));
      onRefresh();
    } catch (err) {
      setError(err.message || "Could not update status");
    } finally {
      setBusy("");
    }
  };

  const stats = [
    { title: "Total Leads", value: workspaceTotal, icon: Users },
    { title: "New Leads", value: counts.New ?? 0, icon: UserPlus },
    { title: "Qualified Leads", value: counts.Qualified ?? 0, icon: UserCheck },
    { title: "Converted Leads", value: counts.Converted ?? 0, icon: TrendingUp },
  ];

  return (
    <div className="leads-page">
      <div className="leads-header">
        <div>
          <span className="eyebrow">
            <Users size={15} aria-hidden="true" />
            CUSTOMER MANAGEMENT
          </span>
          <h1>Leads Management</h1>
          <p>Capture and manage customer leads directly from your workspace and published contact forms.</p>
        </div>

        <button type="button" className="lead-add-btn" onClick={() => setShowModal(true)}>
          <Plus size={18} aria-hidden="true" />
          Add New Lead
        </button>
      </div>

      {error && <p className="meta-counter login-error" role="alert" style={{ marginBottom: 14 }}>{error}</p>}

      <section className="leads-stats">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div className="lead-stat-card" key={stat.title}>
              <div className="lead-stat-top">
                <span>{stat.title}</span>
                <Icon size={22} aria-hidden="true" />
              </div>
              <h2>{stat.value}</h2>
              <p>Live database</p>
            </div>
          );
        })}
      </section>

      <section className="leads-table-section">
        <div className="leads-section-heading">
          <div>
            <h2>All Leads</h2>
            <p>View and manage your customer information.</p>
          </div>
        </div>

        <div className="leads-toolbar">
          <div className="leads-search">
            <Search size={18} aria-hidden="true" />
            <input type="text" aria-label="Search leads" placeholder="Search leads..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select aria-label="Filter leads by status" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="All">All Leads</option>
            <option value="New">New</option>
            <option value="Qualified">Qualified</option>
            <option value="Converted">Converted</option>
          </select>
        </div>

        <div className="leads-table-wrapper">
          <table className="leads-table">
            <thead>
              <tr>
                <th>CONTACT</th>
                <th>COMPANY</th>
                <th>DATE ADDED</th>
                <th>STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead) => (
                <tr key={lead.id}>
                  <td>
                    <div className="lead-contact">
                      <div className="lead-avatar" aria-hidden="true">{(lead.name || "?").charAt(0).toUpperCase()}</div>
                      <div>
                        <h3>{lead.name}</h3>
                        <span><Mail size={12} aria-hidden="true" />{lead.email}</span>
                        <span><Phone size={12} aria-hidden="true" />{lead.phone || "Not provided"}</span>
                      </div>
                    </div>
                  </td>
                  <td><div className="lead-company"><Building2 size={15} aria-hidden="true" />{lead.company || "Not provided"}</div></td>
                  <td><div className="lead-date"><Calendar size={14} aria-hidden="true" />{formatDate(lead.createdAt)}</div></td>
                  <td>
                    <select
                      aria-label={`Status for ${lead.name}`}
                      className={`lead-status ${(lead.status || "new").toLowerCase()}`}
                      value={lead.status}
                      disabled={busy === lead.id}
                      onChange={(e) => updateStatus(lead.id, e.target.value)}
                    >
                      <option value="New">New</option>
                      <option value="Qualified">Qualified</option>
                      <option value="Converted">Converted</option>
                    </select>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="lead-delete-btn"
                      disabled={busy === lead.id}
                      onClick={() => deleteLead(lead.id)}
                      title="Delete lead"
                      aria-label={`Delete lead ${lead.name}`}
                    >
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
              {!loading && leads.length === 0 && (
                <tr>
                  <td colSpan="5">
                    <div className="leads-empty">
                      <Users size={35} aria-hidden="true" />
                      <h3>No leads yet</h3>
                      <p>Add a lead manually or submit the contact form on a published site.</p>
                    </div>
                  </td>
                </tr>
              )}
              {loading && (
                <tr><td colSpan="5"><div className="leads-empty"><p>Loading leads…</p></div></td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {showModal && (
        <div className="lead-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="lead-modal" role="dialog" aria-modal="true" aria-labelledby="add-lead-heading">
            <div className="lead-modal-heading">
              <div>
                <h2 id="add-lead-heading">Add New Lead</h2>
                <p>Enter your customer's information.</p>
              </div>
              <button type="button" aria-label="Close modal" onClick={() => setShowModal(false)}>
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={addLead}>
              <label htmlFor="lead-name">Full Name *</label>
              <input id="lead-name" type="text" placeholder="Enter full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />

              <label htmlFor="lead-email">Email Address *</label>
              <input id="lead-email" type="email" placeholder="Enter email address" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />

              <label htmlFor="lead-phone">Phone Number</label>
              <input id="lead-phone" type="tel" placeholder="Enter phone number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />

              <label htmlFor="lead-company">Company Name</label>
              <input id="lead-company" type="text" placeholder="Enter company name" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />

              <button type="submit" className="lead-add-btn lead-submit" disabled={busy === "create"}>
                <Plus size={17} aria-hidden="true" />
                {busy === "create" ? "Saving…" : "Save Lead"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default Leads;

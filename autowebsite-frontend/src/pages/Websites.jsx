import { useEffect, useState } from "react";
import { Plus, Search, Globe, Pencil, Trash2, Monitor, MoreVertical, Sparkles, ExternalLink, X } from "lucide-react";
import { api } from "../lib/api";

function Websites({ websites = [], onRefresh = () => {}, onOpen = () => {} }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null); // { type: "create" | "rename" | "delete", site?: object }
  const [nameInput, setNameInput] = useState("");

  useEffect(() => {
    if (!modal) return undefined;
    const onKeyDown = (e) => { if (e.key === "Escape") setModal(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modal]);

  const filteredWebsites = websites.filter((website) => {
    const matchesSearch = (website.name || "").toLowerCase().includes(search.toLowerCase());
    const matchesFilter = filter === "All" || website.status === filter;
    return matchesSearch && matchesFilter;
  });

  const run = async (key, fn) => {
    setBusyId(key);
    setError("");
    try {
      await fn();
      await onRefresh();
    } catch (e) {
      setError(e.message || "Action failed");
    } finally {
      setBusyId("");
    }
  };

  const openCreateModal = () => { setNameInput(""); setModal({ type: "create" }); };
  const openRenameModal = (website) => { setNameInput(website.name || ""); setModal({ type: "rename", site: website }); };
  const openDeleteModal = (website) => { setModal({ type: "delete", site: website }); };

  const submitNameModal = (e) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    const current = modal;
    setModal(null);
    if (current.type === "create") {
      run("create", async () => {
        const site = await api.createSite({ name: trimmed });
        await onRefresh();
        onOpen(site);
      });
    } else if (current.type === "rename" && current.site && trimmed !== current.site.name) {
      run(current.site.id, () => api.updateSite(current.site.id, { name: trimmed }));
    }
  };

  const confirmDelete = () => {
    const target = modal?.site;
    setModal(null);
    if (!target) return;
    run(target.id, () => api.deleteSite(target.id));
  };

  const togglePublish = (website) => {
    const next = website.status !== "Published";
    run(website.id, async () => {
      if (next) await api.publish(website.id);
      else await api.updateSite(website.id, { published: false });
    });
  };

  return (
    <div className="websites-page">
      <div className="websites-header">
        <div>
          <h1>My Websites</h1>
          <p>Manage and organize all your websites in one place.</p>
        </div>
        <button type="button" className="primary-btn" onClick={openCreateModal} disabled={busyId === "create"}>
          <Plus size={18} aria-hidden="true" />
          {busyId === "create" ? "Creating..." : "Create Website"}
        </button>
      </div>

      {error && <p className="meta-counter login-error" role="alert" style={{ marginBottom: 16 }}>{error}</p>}

      <div className="website-toolbar">
        <div className="website-search">
          <Search size={18} aria-hidden="true" />
          <input type="text" aria-label="Search websites" placeholder="Search websites..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="website-filters" role="group" aria-label="Filter websites by status">
          {["All", "Draft", "Published"].map((item) => (
            <button type="button" key={item} className={filter === item ? "filter-active active" : ""} aria-pressed={filter === item} onClick={() => setFilter(item)}>
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="website-count"><span>{filteredWebsites.length} Websites</span></div>

      {filteredWebsites.length > 0 ? (
        <div className="website-grid">
          {filteredWebsites.map((website, index) => {
            const isBusy = busyId === website.id;
            return (
              <div className="website-card" key={website.id || `${website.name}-${index}`}>
                <div
                  className="website-preview"
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpen(website)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(website); } }}
                  style={{ cursor: "pointer" }}
                >
                  <div className="website-preview-top">
                    <Globe size={22} aria-hidden="true" />
                    <button
                      type="button"
                      className="website-menu"
                      title="Rename website"
                      aria-label={`Rename ${website.name}`}
                      disabled={isBusy}
                      onClick={(e) => { e.stopPropagation(); openRenameModal(website); }}
                    >
                      <MoreVertical size={18} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="website-preview-content">
                    <Monitor size={38} aria-hidden="true" />
                    <h3>{website.name}</h3>
                    <p>{website.description || website.type || "Website Project"}</p>
                  </div>
                  <div className="website-preview-bottom">
                    <Sparkles size={14} aria-hidden="true" />
                    <span>{website.pageCount ? `${website.pageCount} page(s)` : "Autosite Website"}</span>
                  </div>
                </div>

                <div className="website-info">
                  <div>
                    <h3>{website.name}</h3>
                    <p>{website.description || website.type || "New Website"}</p>
                  </div>
                  <span className={`status-badge ${website.status === "Published" ? "published" : "draft"}`}>
                    {website.status || "Draft"}
                  </span>
                </div>

                <div className="website-actions">
                  <button type="button" className="edit-btn" disabled={isBusy} onClick={() => onOpen(website)}>
                    <Pencil size={15} aria-hidden="true" />Edit
                  </button>
                  <button type="button" className="publish-btn" disabled={isBusy} onClick={() => togglePublish(website)}>
                    {website.status === "Published" ? "Unpublish" : "Publish"}
                  </button>
                  {website.status === "Published" && (
                    <a className="edit-btn" href={`/published/${website.id}`} target="_blank" rel="noopener noreferrer" aria-label={`View published ${website.name}`}>
                      <ExternalLink size={15} aria-hidden="true" />Live
                    </a>
                  )}
                  <button type="button" className="delete-btn" disabled={isBusy} onClick={() => openDeleteModal(website)} title="Delete Website" aria-label={`Delete ${website.name}`}>
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty-websites">
          <Globe size={45} aria-hidden="true" />
          <h3>No websites found</h3>
          <p>{filter === "Published" ? "You haven't published any websites yet." : "Try changing your search or create a new website."}</p>
          <button type="button" className="new-website-btn primary-btn" onClick={openCreateModal}>
            <Plus size={18} aria-hidden="true" />Create Website
          </button>
        </div>
      )}

      {modal && (modal.type === "create" || modal.type === "rename") && (
        <div className="lead-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setModal(null); }}>
          <div className="lead-modal" role="dialog" aria-modal="true" aria-labelledby="site-modal-heading">
            <div className="lead-modal-heading">
              <div>
                <h2 id="site-modal-heading">{modal.type === "create" ? "Create Website" : "Rename Website"}</h2>
                <p>{modal.type === "create" ? "Give your new website a name." : "Enter a new display name."}</p>
              </div>
              <button type="button" aria-label="Close modal" onClick={() => setModal(null)}><X size={20} aria-hidden="true" /></button>
            </div>
            <form onSubmit={submitNameModal}>
              <label htmlFor="site-name-input">Website Name</label>
              <input id="site-name-input" type="text" maxLength={120} value={nameInput} onChange={(e) => setNameInput(e.target.value)} placeholder="My Awesome Site" required autoFocus />
              <button type="submit" className="lead-add-btn lead-submit">
                {modal.type === "create" ? "Create Website" : "Save Name"}
              </button>
            </form>
          </div>
        </div>
      )}

      {modal?.type === "delete" && (
        <div className="lead-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setModal(null); }}>
          <div className="lead-modal" role="dialog" aria-modal="true" aria-labelledby="delete-site-heading">
            <div className="lead-modal-heading">
              <div>
                <h2 id="delete-site-heading">Delete Website</h2>
                <p>Permanently delete <strong>{modal.site?.name}</strong> and all of its pages and version history?</p>
              </div>
              <button type="button" aria-label="Close modal" onClick={() => setModal(null)}><X size={20} aria-hidden="true" /></button>
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 18 }}>
              <button type="button" className="edit-btn" onClick={() => setModal(null)}>Cancel</button>
              <button type="button" className="delete-danger-btn" onClick={confirmDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Websites;

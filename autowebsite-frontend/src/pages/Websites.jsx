import { useState } from "react";
import { Plus, Search, Globe, Pencil, Trash2, Monitor, MoreVertical, Sparkles } from "lucide-react";
import { api } from "../lib/api";

function Websites({ websites = [], onRefresh = () => {}, onOpen = () => {} }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [busy, setBusy] = useState("");

  const filteredWebsites = websites.filter((website) => {
    const matchesSearch = (website.name || "").toLowerCase().includes(search.toLowerCase());
    const matchesFilter = filter === "All" || website.status === filter;
    return matchesSearch && matchesFilter;
  });

  const run = async (label, fn) => {
    setBusy(label);
    try { await fn(); await onRefresh(); } catch (e) { alert(e.message || "Action failed"); } finally { setBusy(""); }
  };

  const createWebsite = () => {
    const name = prompt("Enter website name:");
    if (!name || !name.trim()) return;
    run("create", async () => {
      const site = await api.createSite({ name: name.trim() });
      onOpen(site);
    });
  };

  const editWebsite = (website) => onOpen(website);

  const renameWebsite = (website) => {
    const newName = prompt("Enter new website name:", website.name);
    if (!newName || !newName.trim() || newName.trim() === website.name) return;
    run("rename", () => api.updateSite(website.id, { name: newName.trim() }));
  };

  const deleteWebsite = (website) => {
    if (!window.confirm(`Delete "${website.name}"? This removes its pages too.`)) return;
    run("delete", () => api.deleteSite(website.id));
  };

  const togglePublish = (website) => {
    const next = website.status !== "Published";
    run("publish", async () => {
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
        <button className="primary-btn" onClick={createWebsite} disabled={busy === "create"}>
          <Plus size={18} />
          {busy === "create" ? "Creating..." : "Create Website"}
        </button>
      </div>

      <div className="website-toolbar">
        <div className="website-search">
          <Search size={18} />
          <input type="text" placeholder="Search websites..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="website-filters">
          {["All", "Draft", "Published"].map((item) => (
            <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item}</button>
          ))}
        </div>
      </div>

      <div className="website-count"><span>{filteredWebsites.length} Websites</span></div>

      {filteredWebsites.length > 0 ? (
        <div className="website-grid">
          {filteredWebsites.map((website, index) => (
            <div className="website-card" key={website.id || `${website.name}-${index}`}>
              <div className="website-preview" onClick={() => editWebsite(website)} style={{ cursor: "pointer" }}>
                <div className="website-preview-top">
                  <Globe size={22} />
                  <button className="delete-btn" title="Rename" onClick={(e) => { e.stopPropagation(); renameWebsite(website); }} style={{ padding: 4 }}><MoreVertical size={20} /></button>
                </div>
                <div className="website-preview-content">
                  <Monitor size={38} />
                  <h3>{website.name}</h3>
                  <p>{website.description || website.type || "Website Project"}</p>
                </div>
                <div className="website-preview-bottom">
                  <Sparkles size={16} />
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
                <button className="edit-btn" onClick={() => editWebsite(website)}><Pencil size={15} />Edit</button>
                <button className="publish-btn" onClick={() => togglePublish(website)}>
                  {website.status === "Published" ? "Unpublish" : "Publish"}
                </button>
                <button className="delete-btn" onClick={() => deleteWebsite(website)} title="Delete Website"><Trash2 size={16} /></button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-websites">
          <Globe size={45} />
          <h3>No websites found</h3>
          <p>{filter === "Published" ? "You haven't published any websites yet." : "Try changing your search or create a new website."}</p>
          <button className="primary-btn" onClick={createWebsite}><Plus size={18} />Create Website</button>
        </div>
      )}
    </div>
  );
}

export default Websites;


import { useState } from "react";
import {
  Plus,
  Search,
  Globe,
  Pencil,
  Trash2,
  Monitor,
  MoreVertical,
  Sparkles,
} from "lucide-react";

function Websites({ websites = [], setWebsites = () => {} }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");

  // Search and filter websites
  const filteredWebsites = websites.filter((website) => {
    const matchesSearch = website.name
      ?.toLowerCase()
      .includes(search.toLowerCase());

    const matchesFilter =
      filter === "All" || website.status === filter;

    return matchesSearch && matchesFilter;
  });

  // Create website
  const createWebsite = () => {
    const name = prompt("Enter website name:");

    if (!name || !name.trim()) return;

    setWebsites([
      ...websites,
      {
        name: name.trim(),
        type: "New Website",
        status: "Draft",
      },
    ]);
  };

  // Edit website
  const editWebsite = (website) => {
    const newName = prompt("Enter new website name:", website.name);

    if (!newName || !newName.trim()) return;

    setWebsites(
      websites.map((item) =>
        item === website
          ? { ...item, name: newName.trim() }
          : item
      )
    );
  };

  // Delete website
  const deleteWebsite = (website) => {
    const confirmDelete = window.confirm(
      `Are you sure you want to delete "${website.name}"?`
    );

    if (!confirmDelete) return;

    setWebsites(websites.filter((item) => item !== website));
  };

  // Publish / Unpublish website
  const togglePublish = (website) => {
    setWebsites(
      websites.map((item) =>
        item === website
          ? {
              ...item,
              status:
                item.status === "Published"
                  ? "Draft"
                  : "Published",
            }
          : item
      )
    );
  };

  return (
    <div className="websites-page">

      {/* Header */}
      <div className="websites-header">
        <div>
          <h1>My Websites</h1>
          <p>Manage and organize all your websites in one place.</p>
        </div>

        <button className="primary-btn" onClick={createWebsite}>
          <Plus size={18} />
          Create Website
        </button>
      </div>

      {/* Search and Filters */}
      <div className="website-toolbar">

        <div className="website-search">
          <Search size={18} />
          <input
            type="text"
            placeholder="Search websites..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="website-filters">
          {["All", "Draft", "Published"].map((item) => (
            <button
              key={item}
              className={filter === item ? "active" : ""}
              onClick={() => setFilter(item)}
            >
              {item}
            </button>
          ))}
        </div>

      </div>

      {/* Website Count */}
      <div className="website-count">
        <span>{filteredWebsites.length} Websites</span>
      </div>

      {/* Website Cards */}
      {filteredWebsites.length > 0 ? (
        <div className="website-grid">

          {filteredWebsites.map((website, index) => (
            <div className="website-card" key={website.id || `${website.name}-${index}`}>

              {/* Preview */}
              <div className="website-preview">
                <div className="website-preview-top">
                  <Globe size={22} />
                  <MoreVertical size={20} />
                </div>

                <div className="website-preview-content">
                  <Monitor size={38} />
                  <h3>{website.name}</h3>
                  <p>{website.type || "Website Project"}</p>
                </div>

                <div className="website-preview-bottom">
                  <Sparkles size={16} />
                  <span>Autosite Website</span>
                </div>
              </div>

              {/* Website Information */}
              <div className="website-info">
                <div>
                  <h3>{website.name}</h3>
                  <p>{website.type || "New Website"}</p>
                </div>

                <span
                  className={`status-badge ${
                    website.status === "Published"
                      ? "published"
                      : "draft"
                  }`}
                >
                  {website.status || "Draft"}
                </span>
              </div>

              {/* Website Actions */}
              <div className="website-actions">

                <button
                  className="edit-btn"
                  onClick={() => editWebsite(website)}
                >
                  <Pencil size={15} />
                  Edit
                </button>

                <button
                  className="publish-btn"
                  onClick={() => togglePublish(website)}
                >
                  {website.status === "Published"
                    ? "Unpublish"
                    : "Publish"}
                </button>

                <button
                  className="delete-btn"
                  onClick={() => deleteWebsite(website)}
                  title="Delete Website"
                >
                  <Trash2 size={16} />
                </button>

              </div>

            </div>
          ))}

        </div>
      ) : (

        /* Empty State */
        <div className="empty-websites">
          <Globe size={45} />
          <h3>No websites found</h3>
          <p>
            {filter === "Published"
              ? "You haven't published any websites yet."
              : "Try changing your search or create a new website."}
          </p>

          <button className="primary-btn" onClick={createWebsite}>
            <Plus size={18} />
            Create Website
          </button>
        </div>

      )}

    </div>
  );
}

export default Websites;

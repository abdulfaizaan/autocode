import { useEffect, useState } from "react";
import {
  Monitor,
  Smartphone,
  Palette,
  Layout,
  Plus,
  Trash2,
  Save,
  Eye,
  Globe,
  Sparkles,
  RotateCcw,
  Upload,
} from "lucide-react";
import { api } from "../lib/api";
import { editorStateFromPage, savedPageFromPage } from "../lib/editorPage";

const INITIAL_EDITOR_STATE = editorStateFromPage(null);

function Editor({ siteId, siteName = "", sitePublished = false, pageId, onRefresh = () => {} }) {
  const [title, setTitle] = useState(INITIAL_EDITOR_STATE.title);
  const [subtitle, setSubtitle] = useState(INITIAL_EDITOR_STATE.subtitle);
  const [buttonText, setButtonText] = useState(INITIAL_EDITOR_STATE.buttonText);
  const [themeColor, setThemeColor] = useState(INITIAL_EDITOR_STATE.themeColor);
  const [activeTab, setActiveTab] = useState("Design");
  const [device, setDevice] = useState("desktop");
  const [sections, setSections] = useState(INITIAL_EDITOR_STATE.sections);
  const [pages, setPages] = useState([]);
  const [sourcePage, setSourcePage] = useState(null);
  const [versions, setVersions] = useState([]);
  const [showAllVersions, setShowAllVersions] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState("");
  const [currentPageId, setCurrentPageId] = useState(pageId || null);

  function applyPageState(page) {
    setSourcePage(page);
    setCurrentPageId(page.id);
    const state = editorStateFromPage(page);
    setTitle(state.title);
    setSubtitle(state.subtitle);
    setButtonText(state.buttonText);
    setThemeColor(state.themeColor);
    setSections(state.sections);
  }

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    if (!siteId) {
      return () => { cancelled = true; controller.abort(); };
    }

    api.getSitePages(siteId, { signal: controller.signal })
      .then((sitePages) => {
        if (cancelled) return undefined;
        setPages(sitePages);
        const page = sitePages.find((item) => item.id === pageId) || sitePages[0];
        if (!page) {
          setSourcePage(null);
          setVersions([]);
          return undefined;
        }
        applyPageState(page);
        return api.getVersions(page.id, { signal: controller.signal }).then((list) => {
          if (!cancelled) setVersions(list);
        });
      })
      .catch((error) => {
        if (!cancelled && error?.code !== "ABORTED") setStatus(error.message || "Could not load page");
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [siteId, pageId]);

  const switchPage = async (nextPageId) => {
    const next = pages.find((p) => p.id === nextPageId);
    if (!next) return;
    setStatus("");
    setShowAllVersions(false);
    applyPageState(next);
    try {
      setVersions(await api.getVersions(next.id));
    } catch {
      setVersions([]);
    }
  };

  const addSection = () => {
    setSections([
      ...sections,
      { type: "custom", title: `New Section ${sections.length + 1}`, body: "" },
    ]);
  };

  const updateSection = (index, field, value) => {
    setSections((prev) => prev.map((section, i) => (i === index ? { ...section, [field]: value } : section)));
    const target = sections[index];
    if (target?.type === "hero") {
      if (field === "title") setTitle(value);
      if (field === "body") setSubtitle(value);
      if (field === "cta") setButtonText(value);
    }
  };

  const removeSection = (index) => {
    setSections(sections.filter((_, i) => i !== index));
  };

  async function saveChanges() {
    if (!siteId || !currentPageId) {
      setStatus("Generate or select a site first");
      return;
    }
    setBusy("save");
    setStatus("");
    try {
      const payload = savedPageFromPage(sourcePage, { title, subtitle, buttonText, themeColor, sections });
      const saved = await api.savePage(siteId, currentPageId, {
        title: payload.title,
        sections: payload.sections,
        seo: payload.seo,
        themeColor: payload.themeColor,
      });
      setSourcePage(saved);
      setPages((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
      setStatus("Changes saved");
      setVersions(await api.getVersions(currentPageId));
      onRefresh();
    } catch (error) {
      setStatus(error.message || "Save failed");
    } finally {
      setBusy("");
    }
  }

  async function publishSite() {
    if (!siteId) return setStatus("Generate or select a site first");
    setBusy("publish");
    setStatus("");
    try {
      await api.publish(siteId);
      setStatus("Site published");
      onRefresh();
    } catch (error) {
      setStatus(error.message || "Publish failed");
    } finally {
      setBusy("");
    }
  }

  async function restore(version) {
    setBusy("restore");
    setStatus("");
    try {
      const page = await api.restoreVersion(siteId, currentPageId, version);
      applyPageState(page);
      setVersions(await api.getVersions(page.id));
      setStatus(`Restored version ${version}`);
      onRefresh();
    } catch (error) {
      setStatus(error.message || "Restore failed");
    } finally {
      setBusy("");
    }
  }

  const openPreview = () => {
    if (!siteId) return setStatus("Select a site first");
    if (sitePublished) {
      window.open(`/published/${siteId}`, "_blank", "noopener,noreferrer");
    } else {
      setDevice("desktop");
      setStatus("Publish the site to open the live URL");
    }
  };

  const visibleVersions = showAllVersions ? versions : versions.slice(0, 6);
  const displayName = siteName || sourcePage?.title || "MyWebsite";
  const slugLabel = displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "mywebsite";

  return (
    <div className="editor-page">
      <div className="editor-header">
        <div>
          <span className="eyebrow">
            <Sparkles size={15} aria-hidden="true" />
            WEBSITE DESIGN STUDIO
          </span>
          <h1>Website Editor</h1>
          <p>Customize your website visually.</p>
        </div>

        <div className="editor-header-actions">
          {pages.length > 1 && (
            <select
              className="page-selector"
              aria-label="Select page to edit"
              value={currentPageId || ""}
              onChange={(e) => switchPage(e.target.value)}
            >
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  /{p.slug || p.title}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="preview-btn" onClick={openPreview}>
            <Eye size={17} aria-hidden="true" />
            Preview
          </button>
          <button type="button" className="preview-btn" onClick={publishSite} disabled={Boolean(busy)}>
            <Upload size={17} aria-hidden="true" />
            {busy === "publish" ? "Publishing…" : "Publish"}
          </button>
          <button type="button" className="save-btn" onClick={saveChanges} disabled={Boolean(busy)}>
            <Save size={17} aria-hidden="true" />
            {busy === "save" ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>

      {status && <p className="meta-counter" role="status">{status}</p>}

      {versions.length > 0 && (
        <div className="seo-audit-grid" style={{ marginBottom: 18 }}>
          {visibleVersions.map((version) => (
            <div className="seo-audit-item" key={version.id}>
              <RotateCcw size={17} aria-hidden="true" />
              <span>Version {version.version}</span>
              <button
                type="button"
                className="explore-btn"
                style={{ marginTop: 0, width: "auto", padding: "6px 12px" }}
                disabled={Boolean(busy)}
                onClick={() => restore(version.version)}
              >
                Restore
              </button>
            </div>
          ))}
          {versions.length > 6 && (
            <button
              type="button"
              className="explore-btn"
              style={{ marginTop: 0 }}
              onClick={() => setShowAllVersions((v) => !v)}
            >
              {showAllVersions ? "Show fewer versions" : `Show all ${versions.length} versions`}
            </button>
          )}
        </div>
      )}

      <div className="editor-workspace">
        <aside className="editor-sidebar">
          <div className="editor-tabs">
            <button type="button" className={activeTab === "Design" ? "selected" : ""} onClick={() => setActiveTab("Design")}>
              <Palette size={17} aria-hidden="true" />
              Design
            </button>
            <button type="button" className={activeTab === "Sections" ? "selected" : ""} onClick={() => setActiveTab("Sections")}>
              <Layout size={17} aria-hidden="true" />
              Sections
            </button>
          </div>

          {activeTab === "Design" && (
            <div className="editor-controls">
              <h3>Page Content</h3>
              <label htmlFor="editor-heading">Heading</label>
              <input id="editor-heading" value={title} onChange={(e) => setTitle(e.target.value)} />

              <label htmlFor="editor-description">Description</label>
              <textarea id="editor-description" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />

              <label htmlFor="editor-button-text">Button Text</label>
              <input id="editor-button-text" value={buttonText} onChange={(e) => setButtonText(e.target.value)} />

              <div className="editor-divider"></div>
              <h3>Theme Settings</h3>
              <label htmlFor="editor-theme-color">Primary Colour</label>
              <div className="color-picker">
                <input id="editor-theme-color" type="color" value={themeColor} onChange={(e) => setThemeColor(e.target.value)} />
                <span>{themeColor}</span>
              </div>
            </div>
          )}

          {activeTab === "Sections" && (
            <div className="sections-panel">
              <h3>Website Sections</h3>
              {sections.map((section, index) => (
                <div className="section-item section-item-editable" key={`${section.type}-${index}`}>
                  <div className="section-item-header">
                    <span>
                      <Layout size={16} aria-hidden="true" />
                      {section.type}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${section.title || section.type} section`}
                      onClick={() => removeSection(index)}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                  <input
                    type="text"
                    aria-label={`Section ${index + 1} title`}
                    placeholder="Section title"
                    value={section.title || ""}
                    onChange={(e) => updateSection(index, "title", e.target.value)}
                  />
                  <textarea
                    aria-label={`Section ${index + 1} body`}
                    placeholder="Section body content"
                    value={section.body || ""}
                    onChange={(e) => updateSection(index, "body", e.target.value)}
                  />
                </div>
              ))}

              <button type="button" className="add-section-btn" onClick={addSection}>
                <Plus size={17} aria-hidden="true" />
                Add Section
              </button>
            </div>
          )}
        </aside>

        <main className="editor-canvas">
          <div className="canvas-toolbar">
            <div>
              <Globe size={17} aria-hidden="true" />
              <span>{slugLabel}.autosite</span>
            </div>
            <div className="device-controls">
              <button
                type="button"
                aria-label="Desktop preview"
                aria-pressed={device === "desktop"}
                className={device === "desktop" ? "active-device" : ""}
                onClick={() => setDevice("desktop")}
              >
                <Monitor size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Mobile preview"
                aria-pressed={device === "mobile"}
                className={device === "mobile" ? "active-device" : ""}
                onClick={() => setDevice("mobile")}
              >
                <Smartphone size={18} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="preview-container">
            <div className={`live-preview ${device === "mobile" ? "mobile-preview" : ""}`}>
              <nav className="preview-navbar">
                <h2>{displayName}</h2>
                <div>
                  {(pages.length ? pages : [{ slug: "home" }, { slug: "about" }, { slug: "contact" }]).map((p) => (
                    <span key={p.id || p.slug}>{(p.slug || "page").replace(/^./, (c) => c.toUpperCase())}</span>
                  ))}
                </div>
              </nav>

              {sections.some((section) => section.type === "hero") && (
                <section
                  className="preview-hero"
                  style={{ background: `linear-gradient(135deg, ${themeColor}, #17152d)` }}
                >
                  <div className="preview-hero-content">
                    <span>WELCOME TO {displayName.toUpperCase()}</span>
                    <h1>{title}</h1>
                    <p>{subtitle}</p>
                    <button type="button">{buttonText}</button>
                  </div>
                </section>
              )}

              {sections
                .filter((section) => section.type !== "hero")
                .map((section, index) => (
                  <section className="preview-content-section" key={`${section.type}-${index}`}>
                    <h2>{section.title}</h2>
                    <p>{section.body || "Customize this section for your website."}</p>
                  </section>
                ))}

              <footer className="preview-footer">© 2026 {displayName}. All rights reserved.</footer>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

export default Editor;

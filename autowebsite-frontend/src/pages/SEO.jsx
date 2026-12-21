import { useEffect, useState } from "react";
import {
  Search,
  Globe,
  Target,
  Plus,
  Trash2,
  CheckCircle,
  AlertCircle,
  Gauge,
  FileText,
  BarChart3,
  X,
} from "lucide-react";
import { api } from "../lib/api";

function SEO({ siteId, sitePublished = false, onRefresh = () => {} }) {
  const [keywords, setKeywords] = useState([]);
  const [newKeyword, setNewKeyword] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState("");
  const [pages, setPages] = useState([]);
  const [page, setPage] = useState(null);
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDescription, setMetaDescription] = useState("");

  useEffect(() => {
    if (!siteId) return undefined;
    let cancelled = false;
    const controller = new AbortController();

    Promise.resolve()
      .then(() => {
        if (!cancelled) { setLoading(true); setStatus(""); }
        return Promise.all([
          api.getSeoReport(siteId, { signal: controller.signal }),
          api.getSitePages(siteId, { signal: controller.signal }),
          api.getSeoKeywords(siteId, { signal: controller.signal }),
        ]);
      })
      .then(([seoReport, sitePages, kwList]) => {
        if (cancelled) return;
        setReport(seoReport);
        setPages(sitePages);
        setKeywords(Array.isArray(kwList) ? kwList : []);
        const first = sitePages[0] || null;
        setPage(first);
        setMetaTitle(first?.seo?.title || "");
        setMetaDescription(first?.seo?.description || "");
      })
      .catch((error) => {
        if (!cancelled && error?.code !== "ABORTED") setStatus(error.message || "Could not load SEO report");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; controller.abort(); };
  }, [siteId]);

  useEffect(() => {
    if (!showModal) return undefined;
    const onKeyDown = (e) => { if (e.key === "Escape") setShowModal(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showModal]);

  const selectPage = (pageId) => {
    const chosen = pages.find((p) => p.id === pageId) || null;
    setPage(chosen);
    setMetaTitle(chosen?.seo?.title || "");
    setMetaDescription(chosen?.seo?.description || "");
  };

  async function fixAll() {
    if (!siteId) return setStatus("Select a site first");
    setBusy("fix");
    setStatus("");
    try {
      const next = await api.fixSeo(siteId);
      setReport(next);
      const refreshedPages = await api.getSitePages(siteId);
      setPages(refreshedPages);
      const fresh = refreshedPages.find((p) => p.id === page?.id) || refreshedPages[0] || null;
      setPage(fresh);
      setMetaTitle(fresh?.seo?.title || "");
      setMetaDescription(fresh?.seo?.description || "");
      setStatus("SEO issues fixed");
      onRefresh();
    } catch (error) {
      setStatus(error.message || "SEO fix failed");
    } finally {
      setBusy("");
    }
  }

  async function saveMeta() {
    if (!siteId || !page) return setStatus("Select a site first");
    setBusy("save");
    setStatus("");
    try {
      const saved = await api.savePage(siteId, page.id, {
        title: page.title,
        sections: page.sections,
        themeColor: page.themeColor,
        seo: { ...(page.seo || {}), title: metaTitle, description: metaDescription, altTextMissing: Boolean(page.seo?.altTextMissing) },
      });
      setPage(saved);
      setPages((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
      setReport(await api.getSeoReport(siteId));
      setStatus("Meta tags saved");
      onRefresh();
    } catch (error) {
      setStatus(error.message || "Could not save meta tags");
    } finally {
      setBusy("");
    }
  }

  async function addKeyword(e) {
    e?.preventDefault();
    if (!siteId || !newKeyword.trim()) return;
    setBusy("kw");
    setStatus("");
    try {
      const created = await api.addSeoKeyword(siteId, newKeyword.trim());
      setKeywords((prev) => [created, ...prev]);
      setNewKeyword("");
      setShowModal(false);
    } catch (error) {
      setStatus(error.message || "Could not add keyword");
    } finally {
      setBusy("");
    }
  }

  async function deleteKeyword(id) {
    if (!siteId) return;
    setBusy(id);
    try {
      await api.deleteSeoKeyword(siteId, id);
      setKeywords((prev) => prev.filter((keyword) => keyword.id !== id));
    } catch (error) {
      setStatus(error.message || "Could not delete keyword");
    } finally {
      setBusy("");
    }
  }

  const hasReport = !!report;
  const issue = (key) => report?.issues?.some((i) => i.key === key);
  const auditItems = [
    { name: "Meta title is configured", status: !hasReport ? "unknown" : issue("titleMissing") ? "pending" : "done" },
    { name: "Meta description is configured", status: !hasReport ? "unknown" : issue("descriptionMissing") ? "pending" : "done" },
    { name: "Image alt text", status: !hasReport ? "unknown" : issue("altTextMissing") ? "pending" : "done" },
    { name: "XML sitemap (/sitemap.xml)", status: !siteId ? "unknown" : sitePublished ? "done" : "pending" },
    { name: "Robots.txt (/robots.txt)", status: !siteId ? "unknown" : sitePublished ? "done" : "pending" },
    { name: "Broken links check", status: "unknown" },
  ];

  const seoStats = [
    { title: "SEO Score", value: report ? `${report.score}/100` : "—", icon: Gauge, change: report ? "From SEO report" : "Select a site" },
    { title: "Open Issues", value: report ? String(report.issues?.length ?? 0) : "—", icon: AlertCircle, change: report?.issues?.length ? "Needs fixes" : report ? "All clear" : "No report" },
    { title: "Keywords Tracked", value: String(keywords.length), icon: Target, change: "Saved to database" },
    { title: "Pages Audited", value: String(pages.length), icon: Globe, change: "Current site pages" },
  ];

  return (
    <div className="seo-page">
      <div className="seo-header">
        <div>
          <span className="eyebrow">
            <Search size={15} aria-hidden="true" />
            SEARCH ENGINE OPTIMIZATION
          </span>
          <h1>SEO Dashboard</h1>
          <p>Monitor your website SEO health, keywords, and meta tags.</p>
        </div>

        <button type="button" className="seo-add-btn" onClick={fixAll} disabled={Boolean(busy) || !siteId}>
          <CheckCircle size={18} aria-hidden="true" />
          {busy === "fix" ? "Fixing…" : "Fix all issues"}
        </button>
      </div>

      {!siteId && <p className="meta-counter" style={{ marginBottom: 12 }}>Select a website to load its SEO report.</p>}
      {siteId && loading && <p className="meta-counter" style={{ marginBottom: 12 }}>Loading SEO report…</p>}
      {status && <p className="meta-counter" role="status" style={{ marginBottom: 12 }}>{status}</p>}

      <section className="seo-stats">
        {seoStats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div className="seo-stat-card" key={stat.title}>
              <div className="seo-stat-top"><span>{stat.title}</span><Icon size={22} aria-hidden="true" /></div>
              <h2>{stat.value}</h2>
              <span className="seo-stat-change">{stat.change}</span>
            </div>
          );
        })}
      </section>

      <section className="seo-main-grid">
        <div className="seo-score-card">
          <div className="seo-section-title">
            <div><h2>Website SEO Score</h2><p>Your overall optimization performance.</p></div>
            <Gauge size={22} aria-hidden="true" />
          </div>
          <div className="seo-score-circle"><div><h2>{report?.score ?? "—"}</h2><span>out of 100</span></div></div>
          <h3>{report ? (report.score >= 80 ? "Excellent Performance!" : report.score >= 50 ? "Good progress" : "Needs attention") : "No report loaded"}</h3>
          <p>{report ? (report.score >= 80 ? "Your website has a strong SEO foundation." : "Fix the issues below to improve search visibility.") : "Select a website to audit."}</p>
          <div className="seo-progress"><div style={{ width: `${report?.score ?? 0}%` }}></div></div>
        </div>

        <div className="seo-performance-card">
          <div className="seo-section-title">
            <div><h2>Website Performance</h2><p>External Core Web Vitals provider not connected.</p></div>
            <BarChart3 size={22} aria-hidden="true" />
          </div>
          <div className="performance-item"><div><span>Page Speed</span><h3>Not measured</h3></div><span className="performance-good">Connect analytics</span></div>
          <div className="performance-item"><div><span>Mobile Optimization</span><h3>Responsive HTML</h3></div><span className="performance-good">Built-in</span></div>
          <div className="performance-item"><div><span>Sitemap &amp; Robots</span><h3>Generated on publish</h3></div><span className="performance-good">Built-in</span></div>
        </div>
      </section>

      <section className="seo-keyword-section">
        <div className="seo-section-heading">
          <div>
            <h2>Keyword Tracking</h2>
            <p>Target keywords persisted per website in the database.</p>
          </div>
          <button type="button" className="seo-add-btn" disabled={!siteId} onClick={() => setShowModal(true)}>
            <Plus size={17} aria-hidden="true" />
            Add Keyword
          </button>
        </div>

        <div className="seo-table-wrapper">
          <table className="seo-table">
            <thead>
              <tr><th>Keyword</th><th>Status</th><th>Added</th><th>Action</th></tr>
            </thead>
            <tbody>
              {keywords.map((keyword) => (
                <tr key={keyword.id}>
                  <td><div className="keyword-name"><Search size={16} aria-hidden="true" />{keyword.name}</div></td>
                  <td><span className="keyword-status improving">{keyword.status}</span></td>
                  <td>{keyword.createdAt ? new Date(keyword.createdAt).toLocaleDateString() : "—"}</td>
                  <td>
                    <button type="button" className="seo-delete-btn" disabled={busy === keyword.id} onClick={() => deleteKeyword(keyword.id)} title="Delete keyword" aria-label={`Delete keyword ${keyword.name}`}>
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
              {keywords.length === 0 && (
                <tr><td colSpan="4" style={{ textAlign: "center", padding: 24, color: "#8792a7" }}>No keywords tracked yet for this site.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="seo-audit-section">
        <div className="seo-section-title">
          <div><h2>SEO Audit Checklist</h2><p>Important optimization tasks for your website.</p></div>
          <FileText size={22} aria-hidden="true" />
        </div>
        <div className="seo-audit-grid">
          {auditItems.map((item) => (
            <div className="seo-audit-item" key={item.name}>
              {item.status === "done" ? <CheckCircle size={19} className="audit-done" aria-hidden="true" /> : <AlertCircle size={19} className="audit-pending" aria-hidden="true" />}
              <span>{item.name}</span>
              <strong className={item.status === "done" ? "completed" : "pending"}>
                {item.status === "done" ? "Completed" : item.status === "unknown" ? "Not checked" : "Pending"}
              </strong>
            </div>
          ))}
        </div>
      </section>

      <section className="seo-meta-section">
        <div className="seo-section-title">
          <div><h2>Meta Tags Editor</h2><p>Customize how your website appears in search results.</p></div>
          {pages.length > 1 && (
            <select className="page-selector" aria-label="Select page for meta tags" value={page?.id || ""} onChange={(e) => selectPage(e.target.value)}>
              {pages.map((p) => <option key={p.id} value={p.id}>/{p.slug || p.title}</option>)}
            </select>
          )}
        </div>
        <div className="seo-meta-form">
          <label htmlFor="seo-meta-title">Meta Title</label>
          <input id="seo-meta-title" type="text" value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} placeholder="Enter website title" />
          <span className="meta-counter">{metaTitle.length}/60 characters</span>

          <label htmlFor="seo-meta-description">Meta Description</label>
          <textarea id="seo-meta-description" value={metaDescription} onChange={(e) => setMetaDescription(e.target.value)} placeholder="Enter website description" />
          <span className="meta-counter">{metaDescription.length}/160 characters</span>

          <button type="button" className="seo-add-btn" onClick={saveMeta} disabled={Boolean(busy) || !page} style={{ marginTop: 12 }}>
            <CheckCircle size={17} aria-hidden="true" />
            {busy === "save" ? "Saving…" : "Save meta tags"}
          </button>
        </div>

        <div className="google-preview">
          <span>Google Search Preview</span>
          <h3>{metaTitle || "Your Website Title"}</h3>
          <p>https://yourwebsite.com</p>
          <span>{metaDescription || "Your website description will appear here."}</span>
        </div>
      </section>

      {showModal && (
        <div className="seo-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="seo-modal" role="dialog" aria-modal="true" aria-labelledby="add-keyword-heading">
            <div className="seo-modal-heading">
              <div><h2 id="add-keyword-heading">Add New Keyword</h2><p>Enter a keyword to track.</p></div>
              <button type="button" aria-label="Close modal" onClick={() => setShowModal(false)}><X size={20} aria-hidden="true" /></button>
            </div>
            <form onSubmit={addKeyword}>
              <label htmlFor="keyword-name-input">Keyword Name</label>
              <input id="keyword-name-input" type="text" placeholder="Example: AI website builder" value={newKeyword} onChange={(e) => setNewKeyword(e.target.value)} required autoFocus />
              <button type="submit" className="seo-add-btn seo-modal-submit" disabled={busy === "kw"}>
                <Plus size={17} aria-hidden="true" />
                {busy === "kw" ? "Adding…" : "Add Keyword"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default SEO;

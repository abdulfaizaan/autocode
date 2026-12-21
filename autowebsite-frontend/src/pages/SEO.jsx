import { useEffect, useState } from "react";

import {
  Search,
  TrendingUp,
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

function SEO({ siteId }) {
  const [keywords, setKeywords] = useState([
    { id: 1, name: "website builder", position: 4, volume: "12.5K", status: "Improving" },
    { id: 2, name: "AI website design", position: 8, volume: "8.2K", status: "Improving" },
    { id: 3, name: "portfolio website", position: 12, volume: "5.4K", status: "Declining" },
    { id: 4, name: "business website", position: 6, volume: "9.8K", status: "Improving" },
  ]);

  const [newKeyword, setNewKeyword] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [report, setReport] = useState({ score: 0, issues: [] });
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(null);

  const [metaTitle, setMetaTitle] = useState("");
  const [metaDescription, setMetaDescription] = useState("");

  useEffect(() => {
    if (!siteId) return;
    api.getSeoReport(siteId).then(setReport).catch((error) => setStatus(error.message || "Could not load SEO report"));
    api.getSitePages(siteId).then((pages) => {
      const first = pages[0];
      if (!first) return;
      setPage(first);
      setMetaTitle(first.seo?.title || "");
      setMetaDescription(first.seo?.description || "");
    }).catch(() => {});
  }, [siteId]);

  async function fixAll() {
    if (!siteId) return setStatus("Select a site first");
    try {
      const next = await api.fixSeo(siteId);
      setReport(next);
      if (page) {
        const pages = await api.getSitePages(siteId);
        const fresh = pages.find((p) => p.id === page.id) || pages[0];
        if (fresh) { setPage(fresh); setMetaTitle(fresh.seo?.title || ""); setMetaDescription(fresh.seo?.description || ""); }
      }
      setStatus("SEO issues fixed");
    } catch (error) {
      setStatus(error.message || "SEO fix failed");
    }
  }

  async function saveMeta() {
    if (!siteId || !page) return setStatus("Select a site first");
    try {
      const saved = await api.savePage(siteId, page.id, { ...page, seo: { ...(page.seo || {}), title: metaTitle, description: metaDescription, altTextMissing: page.seo?.altTextMissing || false } });
      setPage(saved);
      setReport(await api.getSeoReport(siteId));
      setStatus("Meta tags saved");
    } catch (error) {
      setStatus(error.message || "Could not save meta tags");
    }
  }

  // ponytail: keyword tracking stays local UI state until Person B adds the analytics endpoint.
  const auditItems = [
    { name: "Meta title is configured", done: !report.issues.some((issue) => issue.key === "titleMissing") },
    { name: "Meta description is configured", done: !report.issues.some((issue) => issue.key === "descriptionMissing") },
    { name: "Mobile-friendly design", done: true },
    { name: "Image alt text", done: !report.issues.some((issue) => issue.key === "altTextMissing") },
    { name: "XML sitemap", done: true },
    { name: "Broken links check", done: false },
  ];

  const addKeyword = () => {
    if (!newKeyword.trim()) return;

    setKeywords((previous) => [
      ...previous,
      {
        id: Date.now(),
        name: newKeyword.trim(),
        position: "-",
        volume: "N/A",
        status: "New",
      },
    ]);

    setNewKeyword("");
    setShowModal(false);
  };

  const deleteKeyword = (id) => {
    setKeywords((previous) =>
      previous.filter((keyword) => keyword.id !== id)
    );
  };

  const seoStats = [
    {
      title: "SEO Score",
      value: `${report.score}/100`,
      icon: Gauge,
      change: "+8.5%",
    },
    {
      title: "Organic Traffic",
      value: "12.8K",
      icon: TrendingUp,
      change: "+12.4%",
    },
    {
      title: "Keywords Tracked",
      value: keywords.length.toString(),
      icon: Target,
      change: "Tracked",
    },
    {
      title: "Indexed Pages",
      value: "48",
      icon: Globe,
      change: "+6 Pages",
    },
  ];

  return (
    <div className="seo-page">

      {/* HEADER */}

      <div className="seo-header">

        <div>
          <span className="eyebrow">
            <Search size={15} />
            SEARCH ENGINE OPTIMIZATION
          </span>

          <h1>SEO Dashboard</h1>

          <p>
            Monitor your website performance and improve search visibility.
          </p>
        </div>

        <button
          className="seo-add-btn"
          onClick={fixAll}
        >
          <CheckCircle size={18} />
          Fix all issues
        </button>

      </div>

      {/* STATISTICS */}

      <section className="seo-stats">

        {seoStats.map((stat) => {
          const Icon = stat.icon;

          return (
            <div className="seo-stat-card" key={stat.title}>

              <div className="seo-stat-top">
                <span>{stat.title}</span>
                <Icon size={22} />
              </div>

              <h2>{stat.value}</h2>

              <span className="seo-stat-change">
                {stat.change}
              </span>

            </div>
          );
        })}

      </section>

      {/* MAIN SEO CONTENT */}

      <section className="seo-main-grid">

        {/* SEO SCORE */}

        <div className="seo-score-card">

          <div className="seo-section-title">
            <div>
              <h2>Website SEO Score</h2>
              <p>Your overall optimization performance.</p>
            </div>

            <Gauge size={22} />
          </div>

          <div className="seo-score-circle">
            <div>
              <h2>{report.score}</h2>
              <span>out of 100</span>
            </div>
          </div>

          <h3>{report.score >= 80 ? "Excellent Performance!" : report.score >= 50 ? "Good progress" : "Needs attention"}</h3>

          <p>
            {report.score >= 80 ? "Your website has a strong SEO foundation. Continue improving your content and technical SEO." : "Fix the issues below to improve your search visibility."}
          </p>

          <div className="seo-progress">
            <div style={{ width: `${report.score}%` }}></div>
          </div>

        </div>

        {/* WEBSITE PERFORMANCE */}

        <div className="seo-performance-card">

          <div className="seo-section-title">
            <div>
              <h2>Website Performance</h2>
              <p>Overview of website optimization.</p>
            </div>

            <BarChart3 size={22} />
          </div>

          <div className="performance-item">
            <div>
              <span>Page Speed</span>
              <h3>94/100</h3>
            </div>

            <span className="performance-good">
              Excellent
            </span>
          </div>

          <div className="performance-bar">
            <div style={{ width: "94%" }}></div>
          </div>

          <div className="performance-item">
            <div>
              <span>Mobile Optimization</span>
              <h3>88/100</h3>
            </div>

            <span className="performance-good">
              Good
            </span>
          </div>

          <div className="performance-bar">
            <div style={{ width: "88%" }}></div>
          </div>

          <div className="performance-item">
            <div>
              <span>Accessibility</span>
              <h3>91/100</h3>
            </div>

            <span className="performance-good">
              Excellent
            </span>
          </div>

          <div className="performance-bar">
            <div style={{ width: "91%" }}></div>
          </div>

        </div>

      </section>

      {status && <p className="meta-counter">{status}</p>}

      {/* KEYWORD ANALYSIS */}

      <section className="seo-keyword-section">

        <div className="seo-section-heading">

          <div>
            <h2>Keyword Analysis</h2>
            <p>Track and manage your target keywords.</p>
          </div>

          <button
            className="seo-add-btn"
            onClick={() => setShowModal(true)}
          >
            <Plus size={17} />
            Add Keyword
          </button>

        </div>

        <div className="seo-table-wrapper">

          <table className="seo-table">

            <thead>
              <tr>
                <th>Keyword</th>
                <th>Position</th>
                <th>Search Volume</th>
                <th>Performance</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>

              {keywords.map((keyword) => (

                <tr key={keyword.id}>

                  <td>
                    <div className="keyword-name">
                      <Search size={16} />
                      {keyword.name}
                    </div>
                  </td>

                  <td>
                    #{keyword.position}
                  </td>

                  <td>{keyword.volume}</td>

                  <td>
                    <span
                      className={`keyword-status ${
                        keyword.status === "Declining"
                          ? "declining"
                          : "improving"
                      }`}
                    >
                      {keyword.status}
                    </span>
                  </td>

                  <td>
                    <button
                      className="seo-delete-btn"
                      onClick={() => deleteKeyword(keyword.id)}
                      title="Delete keyword"
                    >
                      <Trash2 size={17} />
                    </button>
                  </td>

                </tr>

              ))}

            </tbody>

          </table>

        </div>

      </section>

      {/* SEO AUDIT */}

      <section className="seo-audit-section">

        <div className="seo-section-title">
          <div>
            <h2>SEO Audit Checklist</h2>
            <p>Important optimization tasks for your website.</p>
          </div>

          <FileText size={22} />
        </div>

        <div className="seo-audit-grid">

          {auditItems.map((item, index) => (

            <div className="seo-audit-item" key={index}>

              {item.done ? (
                <CheckCircle size={19} className="audit-done" />
              ) : (
                <AlertCircle size={19} className="audit-pending" />
              )}

              <span>{item.name}</span>

              <strong className={item.done ? "completed" : "pending"}>
                {item.done ? "Completed" : "Pending"}
              </strong>

            </div>

          ))}

        </div>

      </section>

      {/* META TAG EDITOR */}

      <section className="seo-meta-section">

        <div className="seo-section-title">
          <div>
            <h2>Meta Tags Editor</h2>
            <p>Customize how your website appears in search results.</p>
          </div>

          <FileText size={22} />
        </div>

        <div className="seo-meta-form">

          <label>Meta Title</label>

          <input
            type="text"
            value={metaTitle}
            onChange={(e) => setMetaTitle(e.target.value)}
            placeholder="Enter website title"
          />

          <span className="meta-counter">
            {metaTitle.length}/60 characters
          </span>

          <label>Meta Description</label>

          <textarea
            value={metaDescription}
            onChange={(e) => setMetaDescription(e.target.value)}
            placeholder="Enter website description"
          />

          <span className="meta-counter">
            {metaDescription.length}/160 characters
          </span>

          <button className="seo-add-btn" onClick={saveMeta} style={{ marginTop: 12 }}>
            <CheckCircle size={17} />
            Save meta tags
          </button>

        </div>

        {/* GOOGLE SEARCH PREVIEW */}

        <div className="google-preview">

          <span>Google Search Preview</span>

          <h3>{metaTitle || "Your Website Title"}</h3>

          <p>https://yourwebsite.com</p>

          <span>
            {metaDescription || "Your website description will appear here."}
          </span>

        </div>

      </section>

      {/* ADD KEYWORD MODAL */}

      {showModal && (

        <div className="seo-modal-overlay">

          <div className="seo-modal">

            <div className="seo-modal-heading">

              <div>
                <h2>Add New Keyword</h2>
                <p>Enter a keyword to track.</p>
              </div>

              <button onClick={() => setShowModal(false)}>
                <X size={20} />
              </button>

            </div>

            <label>Keyword Name</label>

            <input
              type="text"
              placeholder="Example: AI website builder"
              value={newKeyword}
              onChange={(e) => setNewKeyword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addKeyword()}
            />

            <button
              className="seo-add-btn seo-modal-submit"
              onClick={addKeyword}
            >
              <Plus size={17} />
              Add Keyword
            </button>

          </div>

        </div>

      )}

    </div>
  );
}

export default SEO;
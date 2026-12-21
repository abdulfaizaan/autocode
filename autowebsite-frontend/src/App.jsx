import { useEffect, useState } from "react";

import {
  LayoutDashboard,
  Globe,
  Layers,
  Workflow,
  Search,
  Users,
  Bell,
  Plus,
  Sparkles,
  ArrowUpRight,
  MessageSquare,
  Settings,
  Menu,
  X,
  ExternalLink,
  Code2,
  Palette,
  Monitor,
} from "lucide-react";

import Websites from "./pages/Websites";
import Editor from "./pages/Editor";
import Workflows from "./pages/Workflows";
import SEO from "./pages/SEO";
import Leads from "./pages/Leads";
import Generate from "./pages/Generate";
import Login from "./pages/Login";
import { api } from "./lib/api";

import "./App.css";

const ROUTES = {
  "/": "Studio",
  "/studio": "Studio",
  "/generate": "Generate",
  "/websites": "Websites",
  "/editor": "Editor",
  "/workflows": "Workflows",
  "/seo": "SEO",
  "/leads": "Leads",
};

function pageFromLocation() {
  return ROUTES[window.location.pathname] || "Studio";
}

function navigate(page) {
  const path = Object.keys(ROUTES).find((key) => ROUTES[key] === page) || "/";
  if (window.location.pathname !== path) window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function App() {
  const [active, setActive] = useState(pageFromLocation());
  const [prompt, setPrompt] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [jobId, setJobId] = useState(null);
  const [selectedSiteId, setSelectedSiteId] = useState(null);
  const [selectedPageId, setSelectedPageId] = useState(null);
  const [apiOffline, setApiOffline] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);

  const [websites, setWebsites] = useState([]);

  // SIDEBAR NAVIGATION

  const navigation = [
    { name: "Studio", icon: LayoutDashboard },
    { name: "Generate", icon: Sparkles },
    { name: "Websites", icon: Globe },
    { name: "Editor", icon: Layers },
    { name: "Workflows", icon: Workflow },
    { name: "SEO", icon: Search },
    { name: "Leads", icon: Users },
  ];

  // DASHBOARD STATISTICS

  const [stats, setStats] = useState([
    { title: "Total Websites", value: "0", icon: Globe },
    { title: "Total Leads", value: "0", icon: Users },
    { title: "SEO Score", value: "—", icon: Search },
    { title: "Active Workflows", value: "0", icon: Workflow },
  ]);

  const loadDashboard = () => {
    Promise.all([api.summary(), api.sites()])
      .then(([summary, sites]) => {
        setApiOffline(false);
        if (sites.length) {
          setWebsites(sites);
          setSelectedSiteId((current) => current || sites[0].id);
        }
        const localLeads = (() => { try { return (JSON.parse(localStorage.getItem("autosite_leads")) || []).length; } catch { return 0; } })();
        const localWorkflows = (() => {
          try {
            const list = JSON.parse(localStorage.getItem("autosite_workflows")) || [];
            return list.filter((workflow) => workflow.status === "Active").length;
          } catch { return 0; }
        })();
        setStats((previous) => previous.map((stat) => {
          if (stat.title === "Total Websites") return { ...stat, value: String(summary.websites) };
          if (stat.title === "Total Leads") return { ...stat, value: String(localLeads) };
          if (stat.title === "SEO Score") return { ...stat, value: summary.seoScore ? `${summary.seoScore}%` : "—" };
          if (stat.title === "Active Workflows") return { ...stat, value: String(localWorkflows) };
          return stat;
        }));
      })
      .catch(() => setApiOffline(true));
  };

  useEffect(() => {
    const syncPage = () => setActive(pageFromLocation());
    window.addEventListener("popstate", syncPage);
    if (api.hasToken()) {
      api.me().then(() => { setAuthenticated(true); loadDashboard(); }).catch(() => setAuthenticated(false)).finally(() => setAuthChecking(false));
    } else {
      setAuthChecking(false);
    }
    return () => window.removeEventListener("popstate", syncPage);
  }, []);

  // AI WEBSITE GENERATOR

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      alert("Please describe your website idea first.");
      return;
    }
    try {
      const job = await api.createJob({ prompt, pages: ["home", "about", "contact"], addOns: [] });
      setJobId(job.id);
      setSelectedSiteId(null);
      setSelectedPageId(null);
      setPrompt("");
      navigate("Generate");
    } catch (error) {
      alert(error.message || "Generation could not start");
    }
  };

  // STUDIO DASHBOARD

  const renderStudio = () => (
    <>
      {/* WELCOME SECTION */}

      <section className="welcome-section">
        <div>
          <span className="eyebrow">
            <Sparkles size={15} />
            YOUR CREATIVE WORKSPACE
          </span>

          <h1>
            Good to see you<span>.</span>
          </h1>

          <p>
            Build something amazing with Autosite.
          </p>
        </div>

        <button
          className="new-website-btn"
          onClick={() => navigate("Websites")}
        >
          <Plus size={19} />
          New website
        </button>
      </section>

      {/* AI GENERATOR */}

      <section className="generator">
        <div className="generator-content">
          <span className="eyebrow">
            <Sparkles size={16} />
            AI WEBSITE GENERATOR
          </span>

          <h2>Your idea. Your website.</h2>

          <h2 className="gradient-text">
            Made effortlessly.
          </h2>

          <p>
            Describe your business and let Autosite help
            you create your website experience.
          </p>

          <div className="generator-input">
            <input
              type="text"
              placeholder="Describe the website you want to create..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) =>
                e.key === "Enter" && handleGenerate()
              }
            />

            <button onClick={handleGenerate}>
              <Sparkles size={16} />
              Generate
            </button>
          </div>

          <span className="input-hint">
            Example: A modern portfolio for a creative designer.
          </span>
        </div>

        <div className="generator-decoration">
          <Code2 size={100} strokeWidth={1} />
        </div>
      </section>

      {/* STATISTICS */}

      {apiOffline && <p className="meta-counter">API offline - stats below are local demo values; retry in a moment.</p>}

      <section className="stats-grid">
        {stats.map((stat) => {
          const Icon = stat.icon;

          return (
            <div className="stat-card" key={stat.title}>
              <div className="stat-top">
                <span>{stat.title}</span>
                <Icon size={21} />
              </div>

              <h2>{stat.value}</h2>

              <p>Workspace overview</p>
            </div>
          );
        })}
      </section>

      {/* WEBSITES AND OVERVIEW */}

      <section className="content-grid">
        <div className="websites-section">
          <div className="section-heading">
            <div>
              <h2>Your websites</h2>
              <p>Manage your recent projects.</p>
            </div>

            <button onClick={() => navigate("Websites")}>
              View all
              <ArrowUpRight size={17} />
            </button>
          </div>

          <div className="website-grid">
            {!websites.length && (
              <div className="website-card" style={{ cursor: "default" }}>
                <div className="website-info">
                  <h3>No websites yet</h3>
                  <p>Generate one from the Studio prompt or create a website manually.</p>
                </div>
              </div>
            )}
            {websites.map((website, index) => (
              <div className="website-card" key={website.id || index} onClick={() => openSite(website)} style={{ cursor: "pointer" }}>
                <div className="website-preview">
                  <div className="preview-icon">
                    <Monitor size={42} />
                  </div>

                  <span className="draft-badge">
                    {website.status || "Draft"}
                  </span>
                </div>

                <div className="website-info">
                  <h3>{website.name}</h3>
                  <p>{website.description || website.type || "Website"}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* QUICK OVERVIEW */}

        <aside className="overview-card">
          <h2>Quick overview</h2>
          <p>Workspace tools</p>

          <div className="overview-item">
            <div className="overview-icon">
              <MessageSquare size={21} />
            </div>

            <div>
              <h3>AI Assistant</h3>
              <span>Create and improve content.</span>
            </div>
          </div>

          <div className="overview-item">
            <div className="overview-icon">
              <Workflow size={21} />
            </div>

            <div>
              <h3>Automation</h3>
              <span>Explore visual workflows.</span>
            </div>
          </div>

          <div className="overview-item">
            <div className="overview-icon">
              <Palette size={21} />
            </div>

            <div>
              <h3>Design Studio</h3>
              <span>Customize your website.</span>
            </div>
          </div>

          <button
            className="explore-btn"
            onClick={() => navigate("Editor")}
          >
            Explore workspace
            <ExternalLink size={16} />
          </button>
        </aside>
      </section>

      {/* FOOTER */}

      <footer className="footer">
        Â© 2026 Autosite Studio. Designed to create.
      </footer>
    </>
  );

  // PAGE ROUTING

  const openGenerated = (job) => {
    setSelectedSiteId(job.siteId);
    setSelectedPageId(job.pageId);
    navigate("Editor");
    loadDashboard();
  };

  const openSite = async (site) => {
    const siteId = site?.siteId || site?.id;
    if (!siteId) return;
    setSelectedSiteId(siteId);
    try {
      const pages = await api.getSitePages(siteId);
      setSelectedPageId(pages[0]?.id || null);
    } catch {
      setSelectedPageId(null);
    }
    navigate("Editor");
  };

  const viewGeneratedSite = async (job) => {
    if (!job?.siteId) return;
    try { await api.publish(job.siteId); } catch {}
    window.open(`/published/${job.siteId}`, "_blank", "noopener");
    loadDashboard();
  };

  const renderPage = () => {
    switch (active) {
      case "Studio":
        return renderStudio();

      case "Generate":
        return (
          <Generate
            jobId={jobId}
            onOpenEditor={openGenerated}
            onViewSite={viewGeneratedSite}
            onDone={loadDashboard}
          />
        );

      case "Websites":
        return (
          <Websites
            websites={websites}
            onRefresh={loadDashboard}
            onOpen={openSite}
          />
        );

      case "Editor":
        return (
          <Editor
            siteId={selectedSiteId}
            pageId={selectedPageId}
          />
        );

      case "Workflows":
        return <Workflows />;

      case "SEO":
        return <SEO siteId={selectedSiteId} />;

      case "Leads":
        return <Leads />;

      default:
        return renderStudio();
    }
  };

  // MAIN APP

  if (authChecking) return <div className="login-page"><p className="meta-counter">Checking session…</p></div>;
  if (!authenticated) return <Login onSuccess={() => { setAuthenticated(true); loadDashboard(); }} />;

  return (
    <div className="dashboard">

      {/* SIDEBAR */}

      <aside
        className={`sidebar ${
          sidebarOpen ? "sidebar-open" : ""
        }`}
      >
        <div className="brand">
          <div className="brand-logo">A</div>

          <div>
            <h2>autosite</h2>
            <span>WEBSITE STUDIO</span>
          </div>

          <button
            className="close-sidebar"
            onClick={() => setSidebarOpen(false)}
          >
            <X size={20} />
          </button>
        </div>

        <p className="nav-heading">WORKSPACE</p>

        <nav className="navigation">
          {navigation.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.name}
                className={`nav-item ${
                  active === item.name ? "active" : ""
                }`}
                onClick={() => {
                  navigate(item.name);
                  setSidebarOpen(false);
                }}
              >
                <Icon size={19} />
                <span>{item.name}</span>
              </button>
            );
          })}
        </nav>

        {/* WORKSPACE CARD */}

        <div className="workspace-card">
          <Sparkles size={19} />

          <h3>Your workspace</h3>

          <p>Your creative space is ready.</p>

          <div className="progress">
            <div></div>
          </div>
        </div>

        {/* SETTINGS */}

        <button
          className="sidebar-bottom"
          onClick={() => alert("Settings module coming soon!")}
        >
          <Settings size={18} />
          <span>Settings</span>
        </button>
      </aside>

      {/* MAIN CONTENT */}

      <main className="main-content">

        {/* TOPBAR */}

        <header className="topbar">
          <button
            className="menu-btn"
            onClick={() => setSidebarOpen(!sidebarOpen)}
          >
            <Menu size={23} />
          </button>

          <div className="breadcrumb">
            Workspace <span>/</span> {active}
          </div>

          <div className="top-actions">
            <button className="icon-btn">
              <Bell size={20} />
            </button>

            <button className="profile" onClick={async () => { await api.logout(); setAuthenticated(false); }} title="Sign out">H</button>
          </div>
        </header>

        {/* ACTIVE PAGE */}

        {renderPage()}

      </main>

    </div>
  );
}

export default App;
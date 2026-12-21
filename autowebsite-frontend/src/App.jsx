import { useCallback, useEffect, useState } from "react";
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
  Settings as SettingsIcon,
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
import Settings from "./pages/Settings";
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
  "/settings": "Settings",
};

function pageFromLocation() {
  return ROUTES[window.location.pathname] || "Studio";
}

function siteIdFromLocation() {
  return new URLSearchParams(window.location.search).get("siteId") || null;
}

function navigate(page, siteId = null) {
  const path = Object.keys(ROUTES).find((key) => ROUTES[key] === page) || "/";
  const query = siteId && (page === "Editor" || page === "SEO") ? `?siteId=${encodeURIComponent(siteId)}` : "";
  const nextUrl = `${path}${query}`;
  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.pushState({}, "", nextUrl);
  }
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function App() {
  const [active, setActive] = useState(pageFromLocation);
  const [prompt, setPrompt] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [jobId, setJobId] = useState(null);
  const [selectedSiteId, setSelectedSiteId] = useState(siteIdFromLocation);
  const [selectedPageId, setSelectedPageId] = useState(null);
  const [apiOffline, setApiOffline] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMessage, setAuthMessage] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [userRole, setUserRole] = useState("owner");
  const [workspaceName, setWorkspaceName] = useState("");
  const [websites, setWebsites] = useState([]);
  const [notice, setNotice] = useState("");

  const [stats, setStats] = useState([
    { title: "Total Websites", value: "0", icon: Globe },
    { title: "Total Leads", value: "0", icon: Users },
    { title: "SEO Score", value: "—", icon: Search },
    { title: "Active Workflows", value: "0", icon: Workflow },
  ]);

  const navigation = [
    { name: "Studio", icon: LayoutDashboard },
    { name: "Generate", icon: Sparkles },
    { name: "Websites", icon: Globe },
    { name: "Editor", icon: Layers },
    { name: "Workflows", icon: Workflow },
    { name: "SEO", icon: Search },
    { name: "Leads", icon: Users },
  ];

  const loadDashboard = useCallback(() => {
    return Promise.all([api.summary(), api.sites()])
      .then(([summary, sites]) => {
        setApiOffline(false);
        setWebsites(sites);
        setSelectedSiteId((current) => {
          if (current && sites.some((s) => s.id === current)) return current;
          const nextId = sites[0]?.id || null;
          if (!nextId) setSelectedPageId(null);
          return nextId;
        });
        setStats((previous) => previous.map((stat) => {
          if (stat.title === "Total Websites") return { ...stat, value: String(summary.websites ?? 0) };
          if (stat.title === "Total Leads") return { ...stat, value: String(summary.leads ?? 0) };
          if (stat.title === "SEO Score") return { ...stat, value: summary.seoScore ? `${summary.seoScore}%` : "—" };
          if (stat.title === "Active Workflows") return { ...stat, value: String(summary.activeWorkflows ?? 0) };
          return stat;
        }));
      })
      .catch((error) => {
        if (error?.code !== "UNAUTHORIZED" && error?.code !== "INVALID_TOKEN") {
          setApiOffline(true);
        }
      });
  }, []);

  const clearAuthState = useCallback((message = "") => {
    setAuthenticated(false);
    setWebsites([]);
    setSelectedSiteId(null);
    setSelectedPageId(null);
    setJobId(null);
    setUserEmail("");
    setUserRole("owner");
    setWorkspaceName("");
    setAuthMessage(message);
    setNotice("");
  }, []);

  const hydrateSession = useCallback(() => {
    return api.me().then((me) => {
      setUserEmail(me.email || "");
      setUserRole(me.role || "owner");
      setWorkspaceName(me.workspace?.name || "");
      setAuthenticated(true);
      return loadDashboard();
    });
  }, [loadDashboard]);

  useEffect(() => {
    const syncPage = () => {
      setActive(pageFromLocation());
      const urlSite = siteIdFromLocation();
      if (urlSite) setSelectedSiteId(urlSite);
    };
    window.addEventListener("popstate", syncPage);
    let booting = true;
    api.onUnauthorized(() => {
      if (booting) return;
      clearAuthState("Your session expired. Please sign in again.");
    });
    hydrateSession()
      .catch(() => setAuthenticated(false))
      .finally(() => {
        booting = false;
        setAuthChecking(false);
      });
    return () => window.removeEventListener("popstate", syncPage);
  }, [clearAuthState, hydrateSession]);

  const selectedSite = websites.find((s) => s.id === selectedSiteId) || null;

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      setNotice("Please describe your website idea first.");
      return;
    }
    setNotice("");
    try {
      const job = await api.createJob({ prompt, pages: ["home", "about", "contact"], addOns: [] });
      setJobId(job.id);
      setSelectedSiteId(null);
      setSelectedPageId(null);
      setPrompt("");
      navigate("Generate");
    } catch (error) {
      setNotice(error.message || "Generation could not start");
    }
  };

  const openGenerated = (job) => {
    setSelectedSiteId(job.siteId);
    setSelectedPageId(job.pageId);
    navigate("Editor", job.siteId);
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
    navigate("Editor", siteId);
  };

  const viewGeneratedSite = async (job) => {
    if (!job?.siteId) return;
    try {
      await api.publish(job.siteId);
      window.open(`/published/${job.siteId}`, "_blank", "noopener,noreferrer");
      loadDashboard();
    } catch (error) {
      setNotice(error.message || "Could not publish site");
    }
  };

  const handleSignOut = async () => {
    await api.logout();
    clearAuthState("");
  };

  const renderStudio = () => (
    <>
      <section className="welcome-section">
        <div>
          <span className="eyebrow">
            <Sparkles size={15} aria-hidden="true" />
            {workspaceName ? workspaceName.toUpperCase() : "YOUR CREATIVE WORKSPACE"}
          </span>
          <h1>Good to see you<span>.</span></h1>
          <p>Build something amazing with Autosite.</p>
        </div>

        <button type="button" className="new-website-btn" onClick={() => navigate("Websites")}>
          <Plus size={19} aria-hidden="true" />
          New website
        </button>
      </section>

      <section className="generator">
        <div className="generator-content">
          <span className="eyebrow">
            <Sparkles size={16} aria-hidden="true" />
            AI WEBSITE GENERATOR
          </span>
          <h2>Your idea. Your website.</h2>
          <h2 className="gradient-text">Made effortlessly.</h2>
          <p>Describe your business and let Autosite generate your multi-page website in the background.</p>

          <div className="generator-input">
            <input
              type="text"
              aria-label="Describe the website you want to create"
              placeholder="Describe the website you want to create..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleGenerate()}
            />
            <button type="button" onClick={handleGenerate}>
              <Sparkles size={16} aria-hidden="true" />
              Generate
            </button>
          </div>
          {notice && <p className="meta-counter login-error" role="alert" style={{ marginTop: 10 }}>{notice}</p>}
          <span className="input-hint">Example: A modern portfolio for a creative designer.</span>
        </div>

        <div className="generator-decoration" aria-hidden="true">
          <Code2 size={100} strokeWidth={1} />
        </div>
      </section>

      {apiOffline && <p className="meta-counter" role="status">API unreachable — showing last loaded workspace stats; retry in a moment.</p>}

      <section className="stats-grid">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div className="stat-card" key={stat.title}>
              <div className="stat-top">
                <span>{stat.title}</span>
                <Icon size={21} aria-hidden="true" />
              </div>
              <h2>{stat.value}</h2>
              <p>Live workspace data</p>
            </div>
          );
        })}
      </section>

      <section className="content-grid">
        <div className="websites-section">
          <div className="section-heading">
            <div>
              <h2>Your websites</h2>
              <p>Manage your recent projects.</p>
            </div>
            <button type="button" onClick={() => navigate("Websites")}>
              View all
              <ArrowUpRight size={17} aria-hidden="true" />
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
              <div
                className="website-card"
                key={website.id || index}
                role="button"
                tabIndex={0}
                onClick={() => openSite(website)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openSite(website); } }}
                style={{ cursor: "pointer" }}
              >
                <div className="website-preview">
                  <div className="preview-icon">
                    <Monitor size={42} aria-hidden="true" />
                  </div>
                  <span className="draft-badge">{website.status || "Draft"}</span>
                </div>
                <div className="website-info">
                  <h3>{website.name}</h3>
                  <p>{website.description || website.type || "Website"}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <aside className="overview-card">
          <h2>Quick overview</h2>
          <p>Workspace tools</p>
          <div className="overview-item">
            <div className="overview-icon"><MessageSquare size={21} aria-hidden="true" /></div>
            <div><h3>Lead Capture</h3><span>Forms save directly to Leads.</span></div>
          </div>
          <div className="overview-item">
            <div className="overview-icon"><Workflow size={21} aria-hidden="true" /></div>
            <div><h3>Automation</h3><span>Trigger workflows on events.</span></div>
          </div>
          <div className="overview-item">
            <div className="overview-icon"><Palette size={21} aria-hidden="true" /></div>
            <div><h3>Design Studio</h3><span>Edit pages, themes &amp; SEO.</span></div>
          </div>
          <button type="button" className="explore-btn" onClick={() => navigate("Editor", selectedSiteId)}>
            Explore workspace
            <ExternalLink size={16} aria-hidden="true" />
          </button>
        </aside>
      </section>

      <footer className="footer">© 2026 Autosite Studio. Designed to create.</footer>
    </>
  );

  const renderPage = () => {
    switch (active) {
      case "Studio":
        return renderStudio();
      case "Generate":
        return <Generate jobId={jobId} onOpenEditor={openGenerated} onViewSite={viewGeneratedSite} onDone={loadDashboard} />;
      case "Websites":
        return <Websites websites={websites} onRefresh={loadDashboard} onOpen={openSite} />;
      case "Editor":
        return (
          <Editor
            key={selectedSiteId || "none"}
            siteId={selectedSiteId}
            siteName={selectedSite?.name || ""}
            sitePublished={Boolean(selectedSite?.published)}
            pageId={selectedPageId}
            onRefresh={loadDashboard}
          />
        );
      case "Workflows":
        return <Workflows onRefresh={loadDashboard} />;
      case "SEO":
        return <SEO key={selectedSiteId || "none"} siteId={selectedSiteId} sitePublished={Boolean(selectedSite?.published)} onRefresh={loadDashboard} />;
      case "Leads":
        return <Leads onRefresh={loadDashboard} />;
      case "Settings":
        return (
          <Settings
            userEmail={userEmail}
            workspaceName={workspaceName}
            userRole={userRole}
            onAccountDeleted={() => clearAuthState("Your workspace has been permanently deleted.")}
          />
        );
      default:
        return renderStudio();
    }
  };

  if (authChecking) {
    return <div className="login-page"><p className="meta-counter">Checking session…</p></div>;
  }
  if (!authenticated) {
    return (
      <Login
        message={authMessage}
        onSuccess={() => {
          setAuthMessage("");
          hydrateSession().catch(() => loadDashboard());
        }}
      />
    );
  }

  const profileInitial = (userEmail || "A").charAt(0).toUpperCase();

  return (
    <div className="dashboard">
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-logo" aria-hidden="true">A</div>
          <div>
            <h2>autosite</h2>
            <span>WEBSITE STUDIO</span>
          </div>
          <button type="button" className="close-sidebar" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <p className="nav-heading">WORKSPACE</p>
        <nav className="navigation" aria-label="Primary">
          {navigation.map((item) => {
            const Icon = item.icon;
            return (
              <button
                type="button"
                key={item.name}
                className={`nav-item ${active === item.name ? "active" : ""}`}
                aria-current={active === item.name ? "page" : undefined}
                onClick={() => {
                  navigate(item.name, selectedSiteId);
                  setSidebarOpen(false);
                }}
              >
                <Icon size={19} aria-hidden="true" />
                <span>{item.name}</span>
              </button>
            );
          })}
        </nav>

        <div className="workspace-card">
          <Sparkles size={19} aria-hidden="true" />
          <h3>{workspaceName || "Your workspace"}</h3>
          <p>{websites.length} website(s) ready.</p>
          <div className="progress" aria-hidden="true"><div style={{ width: `${Math.min(100, Math.max(10, websites.length * 20))}%` }}></div></div>
        </div>

        <button
          type="button"
          className={`sidebar-bottom ${active === "Settings" ? "active" : ""}`}
          onClick={() => { navigate("Settings"); setSidebarOpen(false); }}
        >
          <SettingsIcon size={18} aria-hidden="true" />
          <span>Settings</span>
        </button>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button type="button" className="menu-btn" aria-label="Open navigation" onClick={() => setSidebarOpen(!sidebarOpen)}>
            <Menu size={23} aria-hidden="true" />
          </button>
          <div className="breadcrumb">Workspace <span>/</span> {active}</div>
          <div className="top-actions">
            <button type="button" className="icon-btn" aria-label="Notifications (coming soon)" disabled title="Notifications coming soon">
              <Bell size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="profile"
              onClick={handleSignOut}
              title={userEmail ? `Sign out (${userEmail})` : "Sign out"}
              aria-label={userEmail ? `Sign out (${userEmail})` : "Sign out"}
            >
              {profileInitial}
            </button>
          </div>
        </header>
        {renderPage()}
      </main>
    </div>
  );
}

export default App;

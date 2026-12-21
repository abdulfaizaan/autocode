import { useCallback, useEffect, useState } from "react";
import {
  Mail,
  MessageSquare,
  Webhook,
  Activity,
  Send,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  AlertCircle,
} from "lucide-react";

import { API_BASE_URL, apiFetch } from "../api";

function Integrations() {
  const [tab, setTab] = useState("messaging");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Messaging state
  const [msgStatus, setMsgStatus] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [msgLogs, setMsgLogs] = useState([]);
  const [emailForm, setEmailForm] = useState({
    to_email: "",
    subject: "Hello from Autosite",
    body: "This is a test automated email from Autosite.",
  });
  const [waForm, setWaForm] = useState({
    to_phone: "+919876543210",
    body: "Hello from Autosite WhatsApp automation!",
  });

  // Webhooks state
  const [endpoints, setEndpoints] = useState([]);
  const [webhookLogs, setWebhookLogs] = useState([]);
  const [epForm, setEpForm] = useState({
    name: "",
    direction: "outbound",
    url: "",
    events: "lead.created",
    auth_type: "hmac",
  });

  // Events / Kafka state
  const [eventStats, setEventStats] = useState(null);
  const [events, setEvents] = useState([]);
  const [dlq, setDlq] = useState([]);

  const loadMessaging = useCallback(async () => {
    const [status, tpls, logs] = await Promise.all([
      apiFetch("/messaging/status"),
      apiFetch("/messaging/templates"),
      apiFetch("/messaging/logs?limit=25"),
    ]);
    setMsgStatus(status);
    setTemplates(tpls || []);
    setMsgLogs(logs || []);
  }, []);

  const loadWebhooks = useCallback(async () => {
    const [eps, logs] = await Promise.all([
      apiFetch("/webhooks/endpoints"),
      apiFetch("/webhooks/logs?limit=25"),
    ]);
    setEndpoints(eps || []);
    setWebhookLogs(logs || []);
  }, []);

  const loadEvents = useCallback(async () => {
    const [stats, evts, dlqList] = await Promise.all([
      apiFetch("/events/stats"),
      apiFetch("/events?limit=30"),
      apiFetch("/events/dlq?limit=20"),
    ]);
    setEventStats(stats);
    setEvents(evts || []);
    setDlq(dlqList || []);
  }, []);

  const refresh = useCallback(async () => {
    setError("");
    try {
      if (tab === "messaging") await loadMessaging();
      if (tab === "webhooks") await loadWebhooks();
      if (tab === "events") await loadEvents();
    } catch (err) {
      setError(err.message);
    }
  }, [tab, loadMessaging, loadWebhooks, loadEvents]);

  useEffect(() => {
    let cancelled = false;
    const loadTab = async () => {
      try {
        if (tab === "messaging") {
          const [status, tpls, logs] = await Promise.all([
            apiFetch("/messaging/status"),
            apiFetch("/messaging/templates"),
            apiFetch("/messaging/logs?limit=25"),
          ]);
          if (cancelled) return;
          setMsgStatus(status);
          setTemplates(tpls || []);
          setMsgLogs(logs || []);
        } else if (tab === "webhooks") {
          const [eps, logs] = await Promise.all([
            apiFetch("/webhooks/endpoints"),
            apiFetch("/webhooks/logs?limit=25"),
          ]);
          if (cancelled) return;
          setEndpoints(eps || []);
          setWebhookLogs(logs || []);
        } else if (tab === "events") {
          const [stats, evts, dlqList] = await Promise.all([
            apiFetch("/events/stats"),
            apiFetch("/events?limit=30"),
            apiFetch("/events/dlq?limit=20"),
          ]);
          if (cancelled) return;
          setEventStats(stats);
          setEvents(evts || []);
          setDlq(dlqList || []);
        }
        if (!cancelled) setError("");
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    };
    loadTab();
    return () => {
      cancelled = true;
    };
  }, [tab]);

  const sendTestEmail = async (e) => {
    e.preventDefault();
    setNotice("");
    setError("");
    try {
      const log = await apiFetch("/messaging/email/send", {
        method: "POST",
        body: JSON.stringify(emailForm),
      });
      setNotice(`Email processed (${log.status} via ${log.provider}).`);
      await loadMessaging();
    } catch (err) {
      setError(err.message);
    }
  };

  const sendTestWhatsApp = async (e) => {
    e.preventDefault();
    setNotice("");
    setError("");
    try {
      const log = await apiFetch("/messaging/whatsapp/send", {
        method: "POST",
        body: JSON.stringify(waForm),
      });
      setNotice(`WhatsApp processed (${log.status} via ${log.provider}).`);
      await loadMessaging();
    } catch (err) {
      setError(err.message);
    }
  };

  const createEndpoint = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiFetch("/webhooks/endpoints", {
        method: "POST",
        body: JSON.stringify({
          name: epForm.name.trim(),
          direction: epForm.direction,
          url: epForm.direction === "outbound" ? epForm.url.trim() : null,
          events: epForm.events
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          auth_type: epForm.auth_type,
        }),
      });
      setEpForm({
        name: "",
        direction: "outbound",
        url: "",
        events: "lead.created",
        auth_type: "hmac",
      });
      setNotice("Webhook endpoint registered.");
      await loadWebhooks();
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteEndpoint = async (id) => {
    try {
      await apiFetch(`/webhooks/endpoints/${id}`, { method: "DELETE" });
      await loadWebhooks();
    } catch (err) {
      setError(err.message);
    }
  };

  const replayDlq = async (id) => {
    setError("");
    setNotice("");
    try {
      await apiFetch(`/events/dlq/${id}/replay`, { method: "POST" });
      setNotice(`Replayed dead-letter event #${id}.`);
      await loadEvents();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="leads-page">
      <div className="leads-header">
        <div>
          <span className="eyebrow">
            <Activity size={15} />
            PLATFORM INFRASTRUCTURE
          </span>
          <h1>Messaging, Webhooks &amp; Events</h1>
          <p>
            Manage Email &amp; WhatsApp templates, inbound/outbound webhooks,
            and the Kafka/event backbone.
          </p>
        </div>

        <button className="hub-secondary-btn" onClick={refresh}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      <div className="hub-tabs">
        <button
          className={tab === "messaging" ? "active" : ""}
          onClick={() => setTab("messaging")}
        >
          <Mail size={16} /> Messaging
        </button>
        <button
          className={tab === "webhooks" ? "active" : ""}
          onClick={() => setTab("webhooks")}
        >
          <Webhook size={16} /> Webhooks &amp; API
        </button>
        <button
          className={tab === "events" ? "active" : ""}
          onClick={() => setTab("events")}
        >
          <Activity size={16} /> Events / Kafka
        </button>
      </div>

      {error && (
        <div className="hub-error-banner" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      {notice && <div className="hub-status-pill">{notice}</div>}

      {/* MESSAGING TAB */}
      {tab === "messaging" && (
        <div className="hub-stack">
          <div className="hub-two-col">
            <div className="hub-panel">
              <h3>
                <Mail size={18} /> Email Service{" "}
                <span className="hub-chip">
                  {msgStatus?.email?.provider || "simulated"} ·{" "}
                  {msgStatus?.email?.mode || "simulated"}
                </span>
              </h3>
              <form className="hub-form" onSubmit={sendTestEmail}>
                <input
                  type="email"
                  required
                  placeholder="Recipient email"
                  value={emailForm.to_email}
                  onChange={(e) =>
                    setEmailForm({ ...emailForm, to_email: e.target.value })
                  }
                />
                <input
                  type="text"
                  placeholder="Subject"
                  value={emailForm.subject}
                  onChange={(e) =>
                    setEmailForm({ ...emailForm, subject: e.target.value })
                  }
                />
                <textarea
                  rows={3}
                  value={emailForm.body}
                  onChange={(e) =>
                    setEmailForm({ ...emailForm, body: e.target.value })
                  }
                />
                <button type="submit" className="lead-add-btn">
                  <Send size={15} /> Send Test Email
                </button>
              </form>
            </div>

            <div className="hub-panel">
              <h3>
                <MessageSquare size={18} /> WhatsApp Service{" "}
                <span className="hub-chip">
                  {msgStatus?.whatsapp?.provider || "simulated"} ·{" "}
                  {msgStatus?.whatsapp?.mode || "simulated"}
                </span>
              </h3>
              <form className="hub-form" onSubmit={sendTestWhatsApp}>
                <input
                  type="text"
                  required
                  placeholder="+919876543210"
                  value={waForm.to_phone}
                  onChange={(e) =>
                    setWaForm({ ...waForm, to_phone: e.target.value })
                  }
                />
                <textarea
                  rows={4}
                  value={waForm.body}
                  onChange={(e) =>
                    setWaForm({ ...waForm, body: e.target.value })
                  }
                />
                <button type="submit" className="lead-add-btn">
                  <Send size={15} /> Send Test WhatsApp
                </button>
              </form>
            </div>
          </div>

          <div className="hub-panel">
            <h3>Templates ({templates.length})</h3>
            <div className="hub-wf-pills">
              {templates.map((tpl) => (
                <span className="hub-chip" key={tpl.id}>
                  [{tpl.channel}] {tpl.name}
                </span>
              ))}
            </div>
          </div>

          <div className="hub-panel">
            <h3>Recent Message Logs ({msgLogs.length})</h3>
            <div className="leads-table-wrapper">
              <table className="leads-table">
                <thead>
                  <tr>
                    <th>CHANNEL</th>
                    <th>RECIPIENT</th>
                    <th>PROVIDER</th>
                    <th>STATUS</th>
                    <th>CONTENT</th>
                  </tr>
                </thead>
                <tbody>
                  {msgLogs.map((log) => (
                    <tr key={log.id}>
                      <td>{log.channel}</td>
                      <td>{log.recipient}</td>
                      <td>{log.provider}</td>
                      <td>
                        <span className={`hub-step-badge ${log.status}`}>
                          {log.status}
                        </span>
                      </td>
                      <td className="hub-muted">
                        {(log.subject ? `${log.subject} — ` : "") +
                          log.body.slice(0, 70)}
                      </td>
                    </tr>
                  ))}
                  {msgLogs.length === 0 && (
                    <tr>
                      <td colSpan="5" className="hub-muted">
                        No messages sent yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* WEBHOOKS TAB */}
      {tab === "webhooks" && (
        <div className="hub-stack">
          <div className="hub-panel">
            <h3>Register Webhook Endpoint</h3>
            <form className="hub-form-grid-3" onSubmit={createEndpoint}>
              <input
                type="text"
                required
                placeholder="Endpoint name (e.g. Zapier Leads)"
                value={epForm.name}
                onChange={(e) => setEpForm({ ...epForm, name: e.target.value })}
              />
              <select
                value={epForm.direction}
                onChange={(e) =>
                  setEpForm({ ...epForm, direction: e.target.value })
                }
              >
                <option value="outbound">Outbound</option>
                <option value="inbound">Inbound</option>
              </select>
              <select
                value={epForm.auth_type}
                onChange={(e) =>
                  setEpForm({ ...epForm, auth_type: e.target.value })
                }
              >
                <option value="hmac">HMAC-SHA256</option>
                <option value="bearer">Bearer Token</option>
                <option value="api_key">API Key</option>
                <option value="none">None</option>
              </select>
              <input
                type="text"
                placeholder="Target URL (outbound only)"
                value={epForm.url}
                onChange={(e) => setEpForm({ ...epForm, url: e.target.value })}
                disabled={epForm.direction === "inbound"}
              />
              <input
                type="text"
                placeholder="Events (comma-separated)"
                value={epForm.events}
                onChange={(e) =>
                  setEpForm({ ...epForm, events: e.target.value })
                }
              />
              <button type="submit" className="lead-add-btn">
                <Plus size={15} /> Add Endpoint
              </button>
            </form>
          </div>

          <div className="hub-panel">
            <h3>Configured Endpoints ({endpoints.length})</h3>
            <div className="leads-table-wrapper">
              <table className="leads-table">
                <thead>
                  <tr>
                    <th>NAME</th>
                    <th>DIRECTION</th>
                    <th>URL / INBOUND PATH</th>
                    <th>EVENTS</th>
                    <th>AUTH</th>
                    <th>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {endpoints.map((ep) => (
                    <tr key={ep.id}>
                      <td>{ep.name}</td>
                      <td>{ep.direction}</td>
                      <td className="hub-muted">
                        {ep.direction === "inbound"
                          ? `${API_BASE_URL}/webhooks/inbound/${ep.endpoint_key}`
                          : ep.url}
                      </td>
                      <td>{(ep.events || []).join(", ")}</td>
                      <td>{ep.auth_type}</td>
                      <td>
                        <button
                          className="lead-delete-btn"
                          onClick={() => deleteEndpoint(ep.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {endpoints.length === 0 && (
                    <tr>
                      <td colSpan="6" className="hub-muted">
                        No webhook endpoints configured yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="hub-panel">
            <h3>Webhook Logs ({webhookLogs.length})</h3>
            <div className="leads-table-wrapper">
              <table className="leads-table">
                <thead>
                  <tr>
                    <th>DIR</th>
                    <th>EVENT</th>
                    <th>STATUS</th>
                    <th>ATTEMPTS</th>
                    <th>HTTP</th>
                  </tr>
                </thead>
                <tbody>
                  {webhookLogs.map((log) => (
                    <tr key={log.id}>
                      <td>{log.direction}</td>
                      <td>{log.event_type}</td>
                      <td>
                        <span className={`hub-step-badge ${log.status}`}>
                          {log.status}
                        </span>
                      </td>
                      <td>{log.attempts}</td>
                      <td>{log.response_status ?? "—"}</td>
                    </tr>
                  ))}
                  {webhookLogs.length === 0 && (
                    <tr>
                      <td colSpan="5" className="hub-muted">
                        No webhook deliveries recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* EVENTS / KAFKA TAB */}
      {tab === "events" && (
        <div className="hub-stack">
          <div className="leads-stats">
            <div className="lead-stat-card">
              <div className="lead-stat-top">
                <span>Active Broker</span>
                <Activity size={20} />
              </div>
              <h2>{eventStats?.broker || "in_process"}</h2>
              <p>
                Kafka enabled: {eventStats?.kafka_enabled ? "Yes" : "No"} ·
                Worker: {eventStats?.worker_running ? "Running" : "Idle"}
              </p>
            </div>
            <div className="lead-stat-card">
              <div className="lead-stat-top">
                <span>Total Events</span>
                <Activity size={20} />
              </div>
              <h2>{eventStats?.counts?.total ?? 0}</h2>
              <p>Processed: {eventStats?.counts?.processed ?? 0}</p>
            </div>
            <div className="lead-stat-card">
              <div className="lead-stat-top">
                <span>Topics</span>
                <Activity size={20} />
              </div>
              <h2>{eventStats?.topics?.length ?? 0}</h2>
              <p>Configured event channels</p>
            </div>
            <div className="lead-stat-card">
              <div className="lead-stat-top">
                <span>Unresolved DLQ</span>
                <AlertCircle size={20} />
              </div>
              <h2>{eventStats?.dlq_unresolved ?? 0}</h2>
              <p>Dead-letter events awaiting replay</p>
            </div>
          </div>

          <div className="hub-panel">
            <h3>Configured Topics</h3>
            <div className="hub-wf-pills">
              {(eventStats?.topics || []).map((topic) => (
                <span className="hub-chip" key={topic}>
                  {topic}: {eventStats?.topic_counts?.[topic] || 0}
                </span>
              ))}
            </div>
          </div>

          {dlq.length > 0 && (
            <div className="hub-panel">
              <h3>Dead-Letter Queue ({dlq.length})</h3>
              <div className="leads-table-wrapper">
                <table className="leads-table">
                  <thead>
                    <tr>
                      <th>EVENT</th>
                      <th>TOPIC</th>
                      <th>ERROR</th>
                      <th>STATUS</th>
                      <th>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dlq.map((item) => (
                      <tr key={item.id}>
                        <td>{item.event_type}</td>
                        <td>{item.topic}</td>
                        <td className="hub-muted">{item.error_message}</td>
                        <td>{item.resolved ? "Resolved" : "Pending"}</td>
                        <td>
                          {!item.resolved && (
                            <button
                              className="hub-secondary-btn"
                              onClick={() => replayDlq(item.id)}
                            >
                              <RotateCcw size={14} /> Replay
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="hub-panel">
            <h3>Recent Events ({events.length})</h3>
            <div className="leads-table-wrapper">
              <table className="leads-table">
                <thead>
                  <tr>
                    <th>EVENT</th>
                    <th>TOPIC</th>
                    <th>BROKER</th>
                    <th>STATUS</th>
                    <th>ATTEMPTS</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev) => (
                    <tr key={ev.id}>
                      <td>{ev.event_type}</td>
                      <td>{ev.topic}</td>
                      <td>{ev.broker}</td>
                      <td>
                        <span className={`hub-step-badge ${ev.status}`}>
                          {ev.status}
                        </span>
                      </td>
                      <td>{ev.attempts}</td>
                    </tr>
                  ))}
                  {events.length === 0 && (
                    <tr>
                      <td colSpan="5" className="hub-muted">
                        No events published yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Integrations;

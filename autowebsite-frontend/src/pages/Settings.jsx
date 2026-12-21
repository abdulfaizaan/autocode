import { useEffect, useState } from "react";
import { Download, KeyRound, Settings as SettingsIcon, Trash2, X } from "lucide-react";
import { api } from "../lib/api";

function Settings({ userEmail = "", workspaceName = "", userRole = "owner", onAccountDeleted = () => {} }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    if (!confirmDeleteOpen) return undefined;
    const onKeyDown = (e) => { if (e.key === "Escape") setConfirmDeleteOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmDeleteOpen]);

  async function handlePasswordChange(e) {
    e.preventDefault();
    setBusy("password");
    setStatus("");
    setError("");
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setStatus("Password updated. Other active sessions have been signed out.");
    } catch (err) {
      setError(err.message || "Could not update password");
    } finally {
      setBusy("");
    }
  }

  async function handleExport() {
    setBusy("export");
    setStatus("");
    setError("");
    try {
      const data = await api.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `autosite-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatus("Workspace data exported.");
    } catch (err) {
      setError(err.message || "Export failed");
    } finally {
      setBusy("");
    }
  }

  async function handleDeleteAccount() {
    if (!deletePassword) return;
    setConfirmDeleteOpen(false);
    setBusy("delete");
    setStatus("");
    setError("");
    try {
      await api.deleteAccount(deletePassword);
      onAccountDeleted();
    } catch (err) {
      setError(err.message || "Could not delete account");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="seo-page">
      <div className="seo-header">
        <div>
          <span className="eyebrow">
            <SettingsIcon size={15} aria-hidden="true" />
            WORKSPACE &amp; SECURITY
          </span>
          <h1>Settings</h1>
          <p>Manage your account, security, data export, and workspace deletion.</p>
        </div>
      </div>

      {status && <p className="meta-counter" role="status" style={{ marginBottom: 14, color: "#6ee7b7" }}>{status}</p>}
      {error && <p className="meta-counter login-error" role="alert" style={{ marginBottom: 14 }}>{error}</p>}

      <section className="seo-meta-section" style={{ marginBottom: 22 }}>
        <div className="seo-section-title">
          <div>
            <h2>Workspace Profile</h2>
            <p>Signed in as <strong>{userEmail || "unknown"}</strong> ({userRole}) in <strong>{workspaceName || "Workspace"}</strong>.</p>
          </div>
        </div>
        <button type="button" className="seo-add-btn" disabled={Boolean(busy)} onClick={handleExport}>
          <Download size={17} aria-hidden="true" />
          {busy === "export" ? "Exporting…" : "Export workspace data (JSON)"}
        </button>
      </section>

      <section className="seo-meta-section" style={{ marginBottom: 22 }}>
        <div className="seo-section-title">
          <div>
            <h2>Change Password</h2>
            <p>Updating your password signs out all other active sessions.</p>
          </div>
          <KeyRound size={20} aria-hidden="true" />
        </div>
        <form className="seo-meta-form" onSubmit={handlePasswordChange}>
          <label htmlFor="settings-current-pw">Current password</label>
          <input id="settings-current-pw" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" required />
          <label htmlFor="settings-new-pw">New password (min 8 characters in dev, 12 in prod)</label>
          <input id="settings-new-pw" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" minLength={8} required />
          <button type="submit" className="seo-add-btn" disabled={Boolean(busy)} style={{ marginTop: 12 }}>
            <KeyRound size={16} aria-hidden="true" />
            {busy === "password" ? "Updating…" : "Update password"}
          </button>
        </form>
      </section>

      <section className="seo-meta-section" style={{ borderColor: "#5c2638" }}>
        <div className="seo-section-title">
          <div>
            <h2>Danger Zone — Delete Workspace</h2>
            <p>Permanently deletes your workspace, sites, pages, leads, workflows, and account. This cannot be undone.</p>
          </div>
          <Trash2 size={20} aria-hidden="true" />
        </div>
        <form className="seo-meta-form" onSubmit={(e) => { e.preventDefault(); if (deletePassword) setConfirmDeleteOpen(true); }}>
          <label htmlFor="settings-delete-pw">Confirm with your password</label>
          <input id="settings-delete-pw" type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} autoComplete="current-password" required />
          <button type="submit" className="delete-danger-btn" disabled={Boolean(busy)} style={{ marginTop: 12 }}>
            <Trash2 size={16} aria-hidden="true" />
            {busy === "delete" ? "Deleting…" : "Delete workspace permanently"}
          </button>
        </form>
      </section>

      {confirmDeleteOpen && (
        <div className="lead-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setConfirmDeleteOpen(false); }}>
          <div className="lead-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-ws-del-heading">
            <div className="lead-modal-heading">
              <div>
                <h2 id="confirm-ws-del-heading">Are you absolutely sure?</h2>
                <p>Deleting <strong>{workspaceName || "your workspace"}</strong> permanently erases all sites, pages, leads, workflows, and your login account.</p>
              </div>
              <button type="button" aria-label="Close modal" onClick={() => setConfirmDeleteOpen(false)}><X size={20} aria-hidden="true" /></button>
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 18 }}>
              <button type="button" className="edit-btn" onClick={() => setConfirmDeleteOpen(false)}>Cancel</button>
              <button type="button" className="delete-danger-btn" onClick={handleDeleteAccount}>Yes, delete permanently</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Settings;

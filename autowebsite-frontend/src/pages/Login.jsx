import { useState } from "react";
import { Sparkles } from "lucide-react";
import { api } from "../lib/api";

function Login({ onSuccess, message }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState(import.meta.env.DEV ? "owner@autosite.test" : "");
  const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = mode === "register"
        ? await api.register({ email, password, workspaceName })
        : await api.login({ email, password });
      onSuccess(result);
    } catch (requestError) {
      setError(requestError.message || "Authentication failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <span className="eyebrow"><Sparkles size={15} aria-hidden="true" /> AUTOSITE STUDIO</span>
        <h1>{mode === "register" ? "Create workspace" : "Sign in"}</h1>
        <p>{mode === "register" ? "Start building your websites in seconds." : "Use your workspace credentials to continue."}</p>

        {mode === "register" && (
          <>
            <label htmlFor="login-workspace">Workspace name</label>
            <input
              id="login-workspace"
              type="text"
              placeholder="Acme Studio"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              maxLength={100}
              required
            />
          </>
        )}

        <label htmlFor="login-email">Email</label>
        <input
          id="login-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          required
        />

        <label htmlFor="login-password">
          Password{mode === "register" ? " (min 8 chars dev, 12+ prod)" : ""}
        </label>
        <input
          id="login-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === "register" ? "new-password" : "current-password"}
          minLength={mode === "register" ? 8 : undefined}
          required
        />

        {message && <p className="login-error" role="alert">{message}</p>}
        {error && <p className="login-error" role="alert">{error}</p>}

        <button type="submit" disabled={busy}>
          {busy ? "Please wait…" : mode === "register" ? "Create account" : "Sign in"}
        </button>

        <button
          type="button"
          className="login-switch-btn"
          onClick={() => {
            setMode((m) => (m === "login" ? "register" : "login"));
            setError("");
          }}
        >
          {mode === "register" ? "Already have an account? Sign in" : "Need an account? Create one"}
        </button>

        {import.meta.env.DEV && mode === "login" && (
          <p className="login-hint">Fresh installs seed a demo user: owner@autosite.test / demo</p>
        )}
      </form>
    </div>
  );
}

export default Login;

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { api } from "../lib/api";

function Login({ onSuccess }) {
  const [email, setEmail] = useState("owner@autosite.test");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api.login({ email, password });
      onSuccess(result);
    } catch (requestError) {
      setError(requestError.message || "Login failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <span className="eyebrow"><Sparkles size={15} /> AUTOSITE STUDIO</span>
        <h1>Sign in</h1>
        <p>Use your workspace credentials to continue.</p>
        <label htmlFor="login-email">Email</label>
        <input id="login-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
        <label htmlFor="login-password">Password</label>
        <input id="login-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        {error && <p className="login-error" role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="login-hint">Fresh installs seed a demo user: owner@autosite.test / demo</p>
      </form>
    </div>
  );
}

export default Login;

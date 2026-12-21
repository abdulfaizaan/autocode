const TOKEN_KEY = "autosite_token";
const DEMO_CREDENTIALS = { email: "owner@autosite.test", password: "demo" };

let token = typeof localStorage === "undefined" ? null : localStorage.getItem(TOKEN_KEY);
let loginPromise;

function authHeaders() {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request(path, options = {}) {
  if (!token && path !== "/auth/login") await login();
  const response = await fetch(path, {
    ...options,
    headers: { ...authHeaders(), ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
  });
  const contentType = response.headers.get("content-type") || "";
  const body = contentType.includes("json") ? await response.json() : await response.text();
  if (!response.ok) {
    const error = body?.error || { code: "REQUEST_FAILED", message: `Request failed (${response.status})` };
    throw error;
  }
  return body;
}

async function login(credentials = DEMO_CREDENTIALS) {
  if (!loginPromise) {
    loginPromise = (async () => {
      const result = await request("/auth/login", { method: "POST", body: JSON.stringify(credentials) });
      token = result.token;
      if (typeof localStorage !== "undefined") localStorage.setItem(TOKEN_KEY, token);
      return result;
    })().finally(() => { loginPromise = undefined; });
  }
  return loginPromise;
}

export const api = {
  login,
  summary: () => request("/api/dashboard/summary"),
  sites: () => request("/api/sites"),
  createSite: (payload) => request("/api/sites", { method: "POST", body: JSON.stringify(payload) }),
  updateSite: (siteId, payload) => request(`/api/sites/${siteId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteSite: (siteId) => request(`/api/sites/${siteId}`, { method: "DELETE" }),
  createJob: (payload) => request("/generation-jobs", { method: "POST", body: JSON.stringify(payload) }),
  getJob: (id) => request(`/generation-jobs/${id}`),
  advanceJob: (id) => request(`/generation-jobs/${id}/advance`, { method: "POST" }),
  getSitePages: (siteId) => request(`/sites/${siteId}/pages`),
  savePage: (siteId, pageId, payload) => request(`/sites/${siteId}/pages/${pageId}`, { method: "PUT", body: JSON.stringify(payload) }),
  getVersions: (pageId) => request(`/pages/${pageId}/versions`),
  restoreVersion: (siteId, pageId, version) => request(`/sites/${siteId}/pages/${pageId}/restore/${version}`, { method: "POST" }),
  publish: (siteId) => request(`/sites/${siteId}/publish`, { method: "POST" }),
  getPublishedHtml: (siteId) => request(`/published/${siteId}`),
  getSeoReport: (siteId) => request(`/sites/${siteId}/seo/report`),
  fixSeo: (siteId) => request(`/sites/${siteId}/seo/fix-all`, { method: "POST" }),
  isApiError: (error) => Boolean(error?.code && error?.message),
};

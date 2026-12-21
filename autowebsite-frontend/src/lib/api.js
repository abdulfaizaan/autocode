const DEFAULT_TIMEOUT_MS = 15_000;
let unauthorizedHandler = () => {};
let loginPromise;

async function request(path, options = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: externalSignal, headers, ...rest } = options;
  const controller = new AbortController();
  let timedOut = false;
  const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs) : null;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(path, {
      ...rest,
      signal: controller.signal,
      credentials: "same-origin",
      headers: { ...(rest.body ? { "Content-Type": "application/json" } : {}), ...(headers || {}) },
    });
    const contentType = response.headers.get("content-type") || "";
    const body = contentType.includes("json") ? await response.json() : await response.text();
    if (!response.ok) {
      const error = body?.error || { code: "REQUEST_FAILED", message: `Request failed (${response.status})` };
      if (response.status === 401 && path !== "/auth/login" && path !== "/auth/register" && path !== "/auth/change-password" && path !== "/auth/account") {
        unauthorizedHandler();
      }
      throw error;
    }
    return body;
  } catch (error) {
    if (error?.name === "AbortError") {
      if (timedOut) throw { code: "TIMEOUT", message: "Request timed out. Please try again." };
      throw { code: "ABORTED", message: "Request cancelled" };
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
  }
}

async function login(credentials) {
  if (!credentials?.email || !credentials?.password) {
    throw { code: "VALIDATION", message: "Email and password are required" };
  }
  if (!loginPromise) {
    loginPromise = request("/auth/login", { method: "POST", body: JSON.stringify(credentials) })
      .finally(() => { loginPromise = undefined; });
  }
  return loginPromise;
}

async function logout() {
  try { await request("/auth/logout", { method: "POST" }); } catch {}
}

export const api = {
  onUnauthorized: (handler) => {
    unauthorizedHandler = typeof handler === "function" ? handler : () => {};
  },
  login,
  register: (payload) => request("/auth/register", { method: "POST", body: JSON.stringify(payload) }),
  logout,
  me: () => request("/auth/me"),
  changePassword: (payload) => request("/auth/change-password", { method: "POST", body: JSON.stringify(payload) }),
  exportData: () => request("/auth/export"),
  deleteAccount: (password) => request("/auth/account", { method: "DELETE", body: JSON.stringify({ password }) }),
  summary: () => request("/api/dashboard/summary"),
  sites: () => request("/api/sites"),
  createSite: (payload) => request("/api/sites", { method: "POST", body: JSON.stringify(payload) }),
  updateSite: (siteId, payload) => request(`/api/sites/${siteId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteSite: (siteId) => request(`/api/sites/${siteId}`, { method: "DELETE" }),
  createJob: (payload) => request("/generation-jobs", { method: "POST", body: JSON.stringify(payload) }),
  getJob: (id, options) => request(`/generation-jobs/${id}`, options),
  advanceJob: (id) => request(`/generation-jobs/${id}/advance`, { method: "POST" }),
  retryJob: (id) => request(`/generation-jobs/${id}/retry`, { method: "POST" }),
  getSitePages: (siteId, options) => request(`/sites/${siteId}/pages`, options),
  savePage: (siteId, pageId, payload) => request(`/sites/${siteId}/pages/${pageId}`, { method: "PUT", body: JSON.stringify(payload) }),
  getVersions: (pageId, options) => request(`/pages/${pageId}/versions`, options),
  restoreVersion: (siteId, pageId, version) => request(`/sites/${siteId}/pages/${pageId}/restore/${version}`, { method: "POST" }),
  publish: (siteId) => request(`/sites/${siteId}/publish`, { method: "POST" }),
  getPublishedHtml: (siteId) => request(`/published/${siteId}`),
  getSeoReport: (siteId, options) => request(`/sites/${siteId}/seo/report`, options),
  fixSeo: (siteId) => request(`/sites/${siteId}/seo/fix-all`, { method: "POST" }),
  getSeoKeywords: (siteId, options) => request(`/sites/${siteId}/seo/keywords`, options),
  addSeoKeyword: (siteId, name) => request(`/sites/${siteId}/seo/keywords`, { method: "POST", body: JSON.stringify({ name }) }),
  deleteSeoKeyword: (siteId, keywordId) => request(`/sites/${siteId}/seo/keywords/${keywordId}`, { method: "DELETE" }),
  getLeads: (params = {}, options) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set("search", params.search);
    if (params.status && params.status !== "All") qs.set("status", params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request(`/api/leads${suffix}`, options);
  },
  createLead: (payload) => request("/api/leads", { method: "POST", body: JSON.stringify(payload) }),
  updateLead: (leadId, payload) => request(`/api/leads/${leadId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteLead: (leadId) => request(`/api/leads/${leadId}`, { method: "DELETE" }),
  getWorkflows: (options) => request("/api/workflows", options),
  createWorkflow: (payload) => request("/api/workflows", { method: "POST", body: JSON.stringify(payload) }),
  updateWorkflow: (workflowId, payload) => request(`/api/workflows/${workflowId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  runWorkflow: (workflowId) => request(`/api/workflows/${workflowId}/run`, { method: "POST" }),
  deleteWorkflow: (workflowId) => request(`/api/workflows/${workflowId}`, { method: "DELETE" }),
  isApiError: (error) => Boolean(error?.code && error?.message),
};

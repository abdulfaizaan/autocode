import { store } from "./store.js";
import { buildGeneratedSite } from "./ai-service-stub.js";

const timers = new Map();
const retries = new Map();
const STEP_INTERVAL_MS = 350;
const MAX_RETRIES = 2;

export function scheduleJobWorker(jobId, workspaceId) {
  if (timers.has(jobId)) return;
  const tick = () => {
    try {
      const next = store.advanceJob(jobId, workspaceId, buildGeneratedSite);
      retries.delete(jobId);
      if (!next || next.status === "done" || next.status === "failed") {
        timers.delete(jobId);
        return;
      }
      const timer = setTimeout(tick, STEP_INTERVAL_MS);
      timer.unref?.();
      timers.set(jobId, timer);
    } catch (error) {
      const attempt = (retries.get(jobId) || 0) + 1;
      console.error(JSON.stringify({
        level: "error",
        component: "generationWorker",
        jobId,
        attempt,
        message: error?.message || "Generation step failed",
      }));
      if (attempt <= MAX_RETRIES) {
        retries.set(jobId, attempt);
        const timer = setTimeout(tick, STEP_INTERVAL_MS * attempt * 2);
        timer.unref?.();
        timers.set(jobId, timer);
      } else {
        retries.delete(jobId);
        timers.delete(jobId);
        try { store.failJob(jobId, workspaceId, error?.message || "Generation failed"); } catch {}
      }
    }
  };
  const timer = setTimeout(tick, STEP_INTERVAL_MS);
  timer.unref?.();
  timers.set(jobId, timer);
}

export function resumeRunningJobs() {
  for (const job of store.listRunningJobs()) {
    scheduleJobWorker(job.id, job.workspaceId);
  }
}

export function stopAllJobWorkers() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  retries.clear();
}

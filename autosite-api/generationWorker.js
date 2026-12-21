import { store } from "./store.js";
import { buildGeneratedSite } from "./ai-service-stub.js";

const timers = new Map();
const STEP_INTERVAL_MS = 350;

export function scheduleJobWorker(jobId, workspaceId) {
  if (timers.has(jobId)) return;
  const tick = () => {
    try {
      const next = store.advanceJob(jobId, workspaceId, buildGeneratedSite);
      if (!next || next.status === "done") {
        timers.delete(jobId);
        return;
      }
      const timer = setTimeout(tick, STEP_INTERVAL_MS);
      timer.unref?.();
      timers.set(jobId, timer);
    } catch {
      timers.delete(jobId);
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
}

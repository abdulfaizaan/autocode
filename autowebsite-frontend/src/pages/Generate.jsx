import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ExternalLink, LoaderCircle, RotateCcw, Sparkles } from "lucide-react";
import { api } from "../lib/api";

const STEPS = [
  "Understanding business",
  "Choosing structure",
  "Selecting template",
  "Writing content",
  "Designing theme",
  "Creating pages",
  "Generating SEO",
  "Building preview",
  "Publishing draft",
];

function Generate({ jobId, onOpenEditor, onViewSite, onDone }) {
  const [job, setJob] = useState({ step: 0, totalSteps: 9, status: "running", errorMessage: null });
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [pollEpoch, setPollEpoch] = useState(0);
  const onDoneRef = useRef(onDone);

  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);

  useEffect(() => {
    if (!jobId) return undefined;
    let cancelled = false;
    let timerId = null;
    const controller = new AbortController();

    const poll = async () => {
      try {
        const next = await api.getJob(jobId, { signal: controller.signal });
        if (cancelled) return;
        setJob(next);
        if (next.status === "done") {
          onDoneRef.current?.(next);
          return;
        }
        if (next.status === "failed") {
          setError(next.errorMessage || "Generation failed on the server.");
          return;
        }
        timerId = setTimeout(poll, 400);
      } catch (requestError) {
        if (!cancelled && requestError?.code !== "ABORTED") {
          setError(requestError.message || "Generation failed");
        }
      }
    };

    poll();
    return () => {
      cancelled = true;
      controller.abort();
      if (timerId) clearTimeout(timerId);
    };
  }, [jobId, pollEpoch]);

  const handleRetry = async () => {
    if (!jobId) return;
    setRetrying(true);
    setError("");
    try {
      const next = await api.retryJob(jobId);
      setJob(next);
      setPollEpoch((n) => n + 1);
    } catch (err) {
      setError(err.message || "Could not retry generation");
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="generate-page">
      <section className="generator">
        <div className="generator-content">
          <span className="eyebrow"><Sparkles size={16} aria-hidden="true" /> AI WEBSITE GENERATOR</span>
          <h2>{jobId ? "Building your site" : "Generate a website"}</h2>
          <h2 className="gradient-text">{jobId ? "On our server." : "From the Studio prompt."}</h2>
          <p>{jobId ? "Autosite is generating your pages, content, theme and SEO in the background — safe to leave open or return later." : "Go to Studio, describe your site, and click Generate to start a background generation job."}</p>
          {error && <p className="meta-counter login-error" role="alert">{error}</p>}
        </div>
      </section>

      {jobId && (
        <section className="seo-audit-section">
          <div className="seo-section-title">
            <div>
              <h2>Generation progress</h2>
              <p>{job.step} of {job.totalSteps || 9} steps complete{job.status === "failed" ? " — failed." : "."}</p>
            </div>
            <LoaderCircle size={22} className={job.status === "done" ? "audit-done" : ""} aria-hidden="true" />
          </div>

          <div className="seo-audit-grid">
            {STEPS.map((step, index) => {
              const done = index + 1 <= job.step;
              return (
                <div className="seo-audit-item" key={step}>
                  {done ? <Check size={19} className="audit-done" aria-hidden="true" /> : <LoaderCircle size={19} className="audit-pending" aria-hidden="true" />}
                  <span>{step}</span>
                  <strong className={done ? "completed" : "pending"}>{done ? "Done" : "Pending"}</strong>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {job.status === "failed" && (
        <section className="editor-header-actions">
          <button type="button" className="save-btn" disabled={retrying} onClick={handleRetry}>
            <RotateCcw size={17} aria-hidden="true" /> {retrying ? "Retrying…" : "Retry generation"}
          </button>
        </section>
      )}

      {job.status === "done" && (
        <section className="editor-header-actions">
          <button type="button" className="preview-btn" onClick={() => onOpenEditor(job)}>
            <ArrowRight size={17} aria-hidden="true" /> Open editor
          </button>
          <button type="button" className="save-btn" onClick={() => onViewSite(job)}>
            <ExternalLink size={17} aria-hidden="true" /> View site
          </button>
        </section>
      )}
    </div>
  );
}

export default Generate;

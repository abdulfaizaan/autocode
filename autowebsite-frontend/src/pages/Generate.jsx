import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ExternalLink, LoaderCircle, Sparkles } from "lucide-react";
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
  const [job, setJob] = useState({ step: 0, totalSteps: 9, status: "running" });
  const [error, setError] = useState("");
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);

  useEffect(() => {
    if (!jobId) return undefined;
    let cancelled = false;
    const poll = async () => {
      try {
        const next = await api.advanceJob(jobId);
        if (!cancelled) setJob(next);
        if (next.status === "done") { onDoneRef.current?.(next); return; }
        if (!cancelled) setTimeout(poll, 400);
      } catch (requestError) {
        if (!cancelled) setError(requestError.message || "Generation failed");
      }
    };
    poll();
    return () => { cancelled = true; };
  }, [jobId]);

  return (
    <div className="generate-page">
      <section className="generator">
        <div className="generator-content">
          <span className="eyebrow"><Sparkles size={16} /> AI WEBSITE GENERATOR</span>
          <h2>{jobId ? "Building your site" : "Generate a website"}</h2>
          <h2 className="gradient-text">{jobId ? "One step at a time." : "From the Studio prompt."}</h2>
          <p>{jobId ? "Autosite is turning your description into pages, content, design and SEO." : "Go to Studio, describe your site, and click Generate to start a real generation job."}</p>
          {error && <p className="meta-counter">{error}</p>}
        </div>
      </section>

      {jobId && <section className="seo-audit-section">
        <div className="seo-section-title">
          <div>
            <h2>Generation progress</h2>
            <p>{job.step} of {job.totalSteps || 9} steps complete.</p>
          </div>
          <LoaderCircle size={22} className={job.status === "done" ? "audit-done" : ""} />
        </div>

        <div className="seo-audit-grid">
          {STEPS.map((step, index) => {
            const done = index + 1 <= job.step;
            return (
              <div className="seo-audit-item" key={step}>
                {done ? <Check size={19} className="audit-done" /> : <LoaderCircle size={19} className="audit-pending" />}
                <span>{step}</span>
                <strong className={done ? "completed" : "pending"}>{done ? "Done" : "Pending"}</strong>
              </div>
            );
          })}
        </div>
      </section>}

      {job.status === "done" && (
        <section className="editor-header-actions">
          <button className="preview-btn" onClick={() => onOpenEditor(job)}>
            <ArrowRight size={17} /> Open editor
          </button>
          <button className="save-btn" onClick={() => onViewSite(job)}>
            <ExternalLink size={17} /> View site
          </button>
        </section>
      )}
    </div>
  );
}

export default Generate;

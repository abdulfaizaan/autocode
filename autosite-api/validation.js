const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const SLUG_SAFE = /[^a-z0-9-]+/g;
const EMAIL_BASIC = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isPositiveInt(raw) {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

export function parsePagination(query, defaultLimit = 50, maxLimit = 100) {
  const rawLimit = Number(query?.limit);
  const rawOffset = Number(query?.offset);
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  return { limit, offset };
}

export function validateLogin(body) {
  if (!isPlainObject(body)) return { error: "Email and password are required" };
  const { email, password } = body;
  if (typeof email !== "string" || typeof password !== "string") {
    return { error: "Request validation failed" };
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || normalizedEmail.length > 254 || !password || password.length > 1024) {
    return { error: "Request validation failed" };
  }
  return { value: { email: normalizedEmail, password } };
}

export function validateRegister(body, minPasswordLength = 8) {
  if (!isPlainObject(body)) return { error: "Email, password, and workspace name are required" };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const workspaceName = typeof body.workspaceName === "string" ? body.workspaceName.trim() : "";
  if (!email || email.length > 254 || !EMAIL_BASIC.test(email)) {
    return { error: "Valid email address is required" };
  }
  if (password.length < minPasswordLength || password.length > 1024) {
    return { error: `Password must be at least ${minPasswordLength} characters` };
  }
  if (!workspaceName || workspaceName.length > 100) {
    return { error: "Workspace name is required (1-100 characters)" };
  }
  return { value: { email, password, workspaceName } };
}

export function validatePasswordChange(body, minPasswordLength = 8) {
  if (!isPlainObject(body)) return { error: "Current and new passwords are required" };
  const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  if (!currentPassword || currentPassword.length > 1024) {
    return { error: "Current password is required" };
  }
  if (newPassword.length < minPasswordLength || newPassword.length > 1024) {
    return { error: `New password must be at least ${minPasswordLength} characters` };
  }
  if (newPassword === currentPassword) {
    return { error: "New password must be different from current password" };
  }
  return { value: { currentPassword, newPassword } };
}

export function validateSiteCreate(body) {
  if (!isPlainObject(body)) return { error: "Name is required" };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 120) return { error: "Name is required (1-120 characters)" };
  return { value: { name } };
}

export function validateSitePatch(body) {
  if (!isPlainObject(body)) return { error: "Invalid request body" };
  const patch = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120) {
      return { error: "Name is invalid" };
    }
    patch.name = body.name.trim();
  }
  if (body.published !== undefined) {
    if (typeof body.published !== "boolean") return { error: "Published must be a boolean" };
    patch.published = body.published;
  }
  return { value: patch };
}

export function validateJobCreate(body) {
  if (!isPlainObject(body)) return { error: "Prompt is required" };
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) return { error: "Prompt is required" };
  if (prompt.length > 2000) return { error: "Prompt is too long" };

  let pages = [];
  if (body.pages !== undefined) {
    if (!Array.isArray(body.pages) || body.pages.length > 20) {
      return { error: "Pages must be an array of up to 20 slugs" };
    }
    const seen = new Set();
    for (const item of body.pages) {
      if (typeof item !== "string") continue;
      const slug = item.trim().toLowerCase().replace(/\s+/g, "-").replace(SLUG_SAFE, "").slice(0, 64);
      if (slug && !seen.has(slug)) {
        seen.add(slug);
        pages.push(slug);
      }
    }
  }

  let addOns = [];
  if (body.addOns !== undefined) {
    if (!Array.isArray(body.addOns) || body.addOns.length > 20) {
      return { error: "Add-ons must be an array of up to 20 items" };
    }
    addOns = body.addOns
      .filter((a) => typeof a === "string")
      .map((a) => a.trim())
      .filter((a) => a.length > 0 && a.length <= 64);
  }

  return { value: { prompt, pages, addOns } };
}

export function validatePageSave(body) {
  if (!isPlainObject(body)) return { error: "Invalid request body" };
  const patch = {};

  if (body.title !== undefined) {
    if (typeof body.title !== "string" || body.title.length > 200) return { error: "Invalid title" };
    patch.title = body.title;
  }

  if (body.themeColor !== undefined) {
    if (typeof body.themeColor !== "string" || !HEX_COLOR.test(body.themeColor)) {
      return { error: "themeColor must be a hex color (#rgb or #rrggbb)" };
    }
    patch.themeColor = body.themeColor;
  }

  if (body.sections !== undefined) {
    if (!Array.isArray(body.sections) || body.sections.length > 50) return { error: "Invalid sections" };
    const sections = [];
    for (const section of body.sections) {
      if (!isPlainObject(section)) return { error: "Each section must be an object" };
      if (typeof section.type !== "string" || !section.type.trim() || section.type.length > 40) {
        return { error: "Invalid section type" };
      }
      if (section.title !== undefined && (typeof section.title !== "string" || section.title.length > 200)) {
        return { error: "Invalid section title" };
      }
      if (section.body !== undefined && (typeof section.body !== "string" || section.body.length > 10_000)) {
        return { error: "Invalid section body" };
      }
      if (section.cta !== undefined && (typeof section.cta !== "string" || section.cta.length > 100)) {
        return { error: "Invalid section cta" };
      }
      sections.push({
        type: section.type.trim(),
        title: section.title ?? "",
        body: section.body ?? "",
        ...(section.cta !== undefined ? { cta: section.cta } : {}),
      });
    }
    patch.sections = sections;
  }

  if (body.seo !== undefined) {
    if (!isPlainObject(body.seo)) return { error: "Invalid seo" };
    const seo = {};
    for (const [key, max] of [["title", 200], ["description", 500], ["keywords", 500]]) {
      if (body.seo[key] !== undefined) {
        if (typeof body.seo[key] !== "string" || body.seo[key].length > max) return { error: `Invalid seo.${key}` };
        seo[key] = body.seo[key];
      }
    }
    if (body.seo.altTextMissing !== undefined) {
      if (typeof body.seo.altTextMissing !== "boolean") return { error: "Invalid seo.altTextMissing" };
      seo.altTextMissing = body.seo.altTextMissing;
    }
    patch.seo = seo;
  }

  return { value: patch };
}

export const LEAD_STATUSES = ["New", "Qualified", "Converted"];

export function validateLeadCreate(body) {
  if (!isPlainObject(body)) return { error: "Name and email are required" };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const company = typeof body.company === "string" ? body.company.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!name || name.length > 120) return { error: "Name is required (1-120 characters)" };
  if (!email || email.length > 254 || !EMAIL_BASIC.test(email)) return { error: "Valid email address is required" };
  if (phone.length > 40) return { error: "Phone number is too long" };
  if (company.length > 120) return { error: "Company name is too long" };
  if (message.length > 2000) return { error: "Message is too long" };
  return { value: { name, email, phone, company, message, source: body.source === "form" ? "form" : "manual" } };
}

export function validateLeadPatch(body) {
  if (!isPlainObject(body)) return { error: "Invalid request body" };
  const patch = {};
  if (body.status !== undefined) {
    if (!LEAD_STATUSES.includes(body.status)) return { error: "Invalid lead status" };
    patch.status = body.status;
  }
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120) return { error: "Invalid name" };
    patch.name = body.name.trim();
  }
  if (body.phone !== undefined) {
    if (typeof body.phone !== "string" || body.phone.length > 40) return { error: "Invalid phone" };
    patch.phone = body.phone.trim();
  }
  if (body.company !== undefined) {
    if (typeof body.company !== "string" || body.company.length > 120) return { error: "Invalid company" };
    patch.company = body.company.trim();
  }
  return { value: patch };
}

export function validateWorkflowCreate(body) {
  if (!isPlainObject(body)) return { error: "Workflow name is required" };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const category = typeof body.category === "string" ? body.category.trim() : "Custom";
  const triggerType = typeof body.triggerType === "string" ? body.triggerType.trim() : "manual";
  if (!name || name.length > 120) return { error: "Workflow name is required (1-120 characters)" };
  if (description.length > 500) return { error: "Description is too long" };
  if (!category || category.length > 40) return { error: "Invalid category" };
  if (!["manual", "lead.created", "site.published"].includes(triggerType)) {
    return { error: "Invalid triggerType" };
  }
  return { value: { name, description: description || "Automation workflow.", category, triggerType } };
}

export function validateWorkflowPatch(body) {
  if (!isPlainObject(body)) return { error: "Invalid request body" };
  const patch = {};
  if (body.status !== undefined) {
    if (!["Active", "Paused"].includes(body.status)) return { error: "Status must be Active or Paused" };
    patch.status = body.status;
  }
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120) return { error: "Invalid name" };
    patch.name = body.name.trim();
  }
  if (body.description !== undefined) {
    if (typeof body.description !== "string" || body.description.length > 500) return { error: "Invalid description" };
    patch.description = body.description.trim();
  }
  return { value: patch };
}

export function validateKeywordCreate(body) {
  if (!isPlainObject(body)) return { error: "Keyword is required" };
  const keyword = typeof body.name === "string" ? body.name.trim() : "";
  if (!keyword || keyword.length > 120) return { error: "Keyword is required (1-120 characters)" };
  return { value: { name: keyword } };
}

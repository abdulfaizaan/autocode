export const ERRORS = {
  UNAUTHORIZED: "Session required",
  INVALID_TOKEN: "Invalid session",
  VALIDATION: "Request validation failed",
  INVALID_CREDENTIALS: "Invalid email or password",
  CONFLICT: "Resource already exists",
  FORBIDDEN: "Origin not allowed",
  RATE_LIMITED: "Too many requests",
  PAYLOAD_TOO_LARGE: "Request body is too large",
  SERVICE_UNAVAILABLE: "Service unavailable",
  INTERNAL: "Internal server error",
  NOT_FOUND: "Resource not found",
};

export const GENERATION_STEPS = [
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

export const errorResponse = (code, message) => ({ error: { code, message } });

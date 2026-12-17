export const ERRORS = {
  UNAUTHORIZED: "Bearer token required",
  INVALID_TOKEN: "Invalid bearer token",
  VALIDATION: "Request validation failed",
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

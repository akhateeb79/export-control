// Central mapping of API error codes → human-readable, actionable messages.
// Used by the API layer (so every thrown error carries a friendly `.message`)
// and anywhere a caught error is shown to the user. Keep messages short, plain,
// and tell the user what to do next where possible.

const CODE_MESSAGES = {
  // Validation / completeness
  VALIDATION_FAILED: 'Some required information is missing or invalid.',
  CASE_INCOMPLETE: 'This case is missing required details.',
  DOCUMENT_REQUIRED: 'Please attach a document before continuing.',
  EXTRACTION_REQUIRED: 'Review and confirm the extracted fields first.',
  DELETE_CONFIRMATION_REQUIRED: 'Please confirm the deletion to proceed.',
  TENANT_NAME_REQUIRED: 'Please provide an organisation name.',
  ACTIVE_CONTROL_LIST_REQUIRED: 'An active control list is required for this action.',
  DOCUMENT_TEXT_EMPTY: 'No readable text was found in the document.',
  DOCUMENT_CONTENT_UNAVAILABLE: 'The document content could not be read.',
  DOCUMENT_TOO_LARGE: 'The document is too large. Please upload a smaller file.',
  UNSUPPORTED_DOCUMENT_FORMAT: 'This document format is not supported. Use PDF, JPG, PNG, or DOCX.',

  // Not found
  NOT_FOUND: 'The requested item could not be found.',
  DATA_RECORD_NOT_FOUND: 'That record no longer exists.',
  DATA_TABLE_NOT_FOUND: 'That data could not be found.',
  INVALID_CASE_ID: 'This case reference is not valid.',

  // Permissions / account
  PERMISSION_DENIED: 'You do not have permission to perform this action.',
  PERMISSION: 'You do not have permission to perform this action.',
  FORBIDDEN: 'You do not have permission to perform this action.',
  ENTITLEMENT_DENIED: 'Your plan does not include this feature.',
  SUBSCRIPTION_SUSPENDED: 'Your subscription is suspended. Please contact your administrator.',
  TENANT_INACTIVE: 'This organisation account is inactive.',
  AUTHENTICATION_FAILED: 'Unable to sign in with those credentials.',
  MFA_INVALID: 'That verification code is incorrect or has expired.',
  CURRENT_PASSWORD_INVALID: 'Your current password is incorrect.',
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  INTELLIGENCE_DAILY_LIMIT_REACHED: 'The daily intelligence request limit has been reached.',

  // Workflow / cases
  CASE_REFERENCE_EXISTS: 'A case with this reference already exists.',
  CASE_NOT_AMENDABLE: 'This case can no longer be amended in its current state.',
  CASE_HAS_IMMUTABLE_AUDIT_HISTORY: 'This case has a locked audit history and cannot be changed.',
  WORKFLOW_TRANSITION: 'This action is not allowed in the current case state.',

  // Reference data / config / AI
  STALE_REFERENCE_DATA: 'The reference data is out of date. Please refresh and retry.',
  CONFIGURATION_ERROR: 'A configuration problem is preventing this action. Contact your administrator.',
  AGENT_CONFIGURATION_UNAVAILABLE: 'The AI service is not configured. Contact your administrator.',
  AGENT_CONFIG_ERROR: 'The AI service is not configured correctly.',
  AGENT_MODEL_ERROR: 'The AI service could not process this request. Please try again.',
  AGENT_PARSE_ERROR: 'The AI service returned an unexpected result. Please try again.',
  MODEL_OUTPUT_INVALID: 'The AI service returned an unexpected result. Please try again.',
  SCHEDULER_DISABLED: 'Scheduled processing is currently disabled.',

  // Setup / versions
  SETUP_TOKEN_INVALID: 'This setup link is invalid or has expired.',
  SETUP_ALREADY_COMPLETED: 'Setup has already been completed.',
  PUBLISHED_VERSION_IMMUTABLE: 'A published version cannot be modified.',
  VERSION_NOT_ACTIVATABLE: 'This version cannot be activated.',
  VERSION_NOT_RETIRABLE: 'This version cannot be retired.',
};

function statusFallback(status) {
  if (status === 0 || status == null) return 'Network error — please check your connection and try again.';
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'You do not have permission to perform this action.';
  if (status === 404) return 'The requested item could not be found.';
  if (status === 408 || status === 504) return 'The request timed out. Please try again.';
  if (status === 409) return 'This action conflicts with the current state of the record.';
  if (status === 413) return 'The upload is too large.';
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  if (status >= 500) return 'A server error occurred. Please try again shortly.';
  return 'Something went wrong. Please try again.';
}

function humanizeCode(code) {
  if (!code || typeof code !== 'string') return null;
  // Looks like an UPPER_SNAKE code we have no mapping for → gently humanize it.
  if (/^[A-Z0-9_]+$/.test(code)) {
    const s = code.replace(/_/g, ' ').toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1) + '.';
  }
  return code; // already a sentence
}

// Accepts a thrown error (with .body/.status), a raw response body, or a string.
export function errorMessage(input) {
  if (!input) return statusFallback();
  if (typeof input === 'string') return input;

  const status = input.status ?? input.response?.status;
  const body = input.body ?? input;
  const errObj = body && typeof body.error === 'object' ? body.error : null;
  const code = errObj?.code
    || (typeof body?.error === 'string' ? body.error : null)
    || input.code;
  const details = errObj?.details || body?.error?.details || input.details || {};

  // Codes that benefit from the server-provided detail.
  if (code === 'CASE_INCOMPLETE') {
    const missing = Array.isArray(details.missing) && details.missing.length ? details.missing.join(', ') : 'required details';
    const hint = details.hint ? ` ${details.hint}` : '';
    return `Cannot submit — this case is still missing: ${missing}.${hint}`;
  }
  if (code === 'VALIDATION_FAILED') {
    if (details.state) return `This action isn't available while the case is ${details.state}.`;
    if (Array.isArray(details.fields) && details.fields.length) {
      return `Please check these fields: ${details.fields.join(', ')}.`;
    }
    return CODE_MESSAGES.VALIDATION_FAILED;
  }
  if (code === 'IMMUTABLE_RULE') {
    if (details.rule === 'CONFIRMED_SANCTIONS_MATCH') return 'Blocked — a confirmed sanctions match cannot be overridden.';
    if (details.rule === 'WORKFLOW_GUARD') return 'Cannot proceed — the case does not yet meet the conditions for this step.';
    if (details.rule === 'APPROVAL_REQUIRES_SCREENING_AND_CLASSIFICATION') return 'Cannot approve — screening and classification must complete first.';
    return 'This action is not allowed in the current case state.';
  }

  if (code && CODE_MESSAGES[code]) return CODE_MESSAGES[code];
  if (status != null) return humanizeCode(code) || statusFallback(status);
  return humanizeCode(code) || statusFallback();
}

export { CODE_MESSAGES };

import { clearSession, setSession } from './auth';
import { errorMessage } from './errorMessage';

const AUTH_PATHS = ['/api/v1/auth/login', '/api/v1/auth/mfa/verify', '/api/v1/auth/refresh', '/api/v1/auth/session', '/api/v1/auth/logout'];
let refreshPromise = null;
let bootstrapPromise = null;

function isAuthPath(path) {
  return AUTH_PATHS.some((authPath) => path.startsWith(authPath));
}

async function parseBody(response) {
  const contentType = response.headers.get('content-type') || '';
  return contentType.includes('json') ? response.json() : response.text();
}

function redirectToLogin() {
  if (window.location.pathname !== '/login') window.location.assign('/login');
}

async function refreshSession() {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const response = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        credentials: 'include'
      });
      if (!response.ok) return false;
      const body = await parseBody(response);
      if (!body?.user) return false;
      setSession(body.user);
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

export async function apiFetchRaw(path, options = {}, allowRefresh = true) {
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, { ...options, headers, credentials: 'include' });
  if (response.status === 401 && allowRefresh && !isAuthPath(path)) {
    if (await refreshSession()) return apiFetchRaw(path, options, false);
    clearSession();
    redirectToLogin();
  } else if (response.status === 401 && !isAuthPath(path)) {
    clearSession();
    redirectToLogin();
  }
  return response;
}

export async function apiFetch(path, options = {}, allowRefresh = true) {
  let response;
  try {
    response = await apiFetchRaw(path, options, allowRefresh);
  } catch (networkError) {
    // fetch() rejected (offline, DNS, CORS, aborted) — give a readable message.
    const error = new Error(errorMessage({ status: 0 }));
    error.status = 0;
    error.cause = networkError;
    throw error;
  }
  const body = await parseBody(response);
  if (!response.ok) {
    const error = new Error(errorMessage({ body, status: response.status }));
    error.status = response.status;
    error.body = body;
    error.code = (body && typeof body.error === 'object' ? body.error.code : body?.error) || null;
    throw error;
  }
  return body;
}

export async function bootstrapSession() {
  if (bootstrapPromise) return bootstrapPromise;
  bootstrapPromise = (async () => {
    try {
      let response = await fetch('/api/v1/auth/session', {
        headers: { Accept: 'application/json' },
        credentials: 'include'
      });
      if (response.status === 401 && await refreshSession()) {
        response = await fetch('/api/v1/auth/session', {
          headers: { Accept: 'application/json' },
          credentials: 'include'
        });
      }
      if (!response.ok) {
        clearSession();
        return null;
      }
      const body = await parseBody(response);
      return body?.user ? setSession(body.user) : null;
    } catch {
      clearSession();
      return null;
    }
  })().finally(() => {
    bootstrapPromise = null;
  });
  return bootstrapPromise;
}

export async function login(email, password) {
  return apiFetch('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  });
}

export async function verifyMfa(mfaToken, code) {
  return apiFetch('/api/v1/auth/mfa/verify', {
    method: 'POST',
    body: JSON.stringify({ mfa_token: mfaToken, code })
  });
}

export async function logout() {
  try {
    await fetch('/api/v1/auth/logout', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      credentials: 'include'
    });
  } finally {
    clearSession();
  }
}
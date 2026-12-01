let session = null;

export function getSession() {
  return session;
}

export function setSession(user) {
  session = user ? { user } : null;
  return session;
}

export function clearSession() {
  session = null;
}
'use strict';

const ACCESS_COOKIE = 'control_desk_access';
const REFRESH_COOKIE = 'control_desk_refresh';

function parseCookies(header) {
  return String(header || '').split(';').reduce((cookies, part) => {
    const separator = part.indexOf('=');
    if (separator < 0) return cookies;
    const name = part.slice(0, separator).trim();
    if (!name) return cookies;
    const value = part.slice(separator + 1).trim();
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
    return cookies;
  }, {});
}

function serializeCookie(name, value, maxAge) {
  const expires = maxAge === 0 ? '; Expires=Thu, 01 Jan 1970 00:00:00 GMT' : '';
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; HttpOnly${secure}; SameSite=Strict${expires}`;
}

function setAuthCookies(response, { accessToken, refreshToken }) {
  response.append('Set-Cookie', [
    serializeCookie(ACCESS_COOKIE, accessToken, 900),
    serializeCookie(REFRESH_COOKIE, refreshToken, 60 * 60 * 24 * 7)
  ]);
}

function clearAuthCookies(response) {
  response.append('Set-Cookie', [
    serializeCookie(ACCESS_COOKIE, '', 0),
    serializeCookie(REFRESH_COOKIE, '', 0)
  ]);
}

module.exports = {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  parseCookies,
  setAuthCookies,
  clearAuthCookies
};
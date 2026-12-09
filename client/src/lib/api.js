/**
 * Thin fetch wrapper.
 *
 * Uses VITE_API_URL when set (direct to :5000) or falls back to '' so
 * requests hit the Vite proxy at /api/… — both approaches work.
 */
const BASE = import.meta.env.VITE_API_URL ?? '';

export const apiUrl = path => BASE + path;

async function request(path, { body, method = 'GET', headers = {}, binary = false, signal } = {}) {
  const isFile = body instanceof Blob;
  const res = await fetch(apiUrl(path), {
    method,
    signal,
    credentials: 'include',          // always send / receive the auth cookie
    headers: {
      'Content-Type': isFile ? body.type : 'application/json',
      ...headers,
    },
    body: isFile ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.ok && binary) return res.status === 204 ? null : res.blob();

  // Parse JSON regardless of status so we can surface server error messages
  let data;
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  // requireConsent's gate — every authenticated route except /api/auth/*
  // answers 428 until date_of_birth and the current POLICY_VERSION's terms
  // are on file. One place to catch it, so no individual call site needs to.
  if (res.status === 428 && data?.needsConsent && !window.location.pathname.startsWith('/confirm-details')) {
    window.location.href = '/confirm-details';
  }

  // Waitlist gate (Prompt 89) — a 'waiting' account's request anywhere else
  // comes back 403 'waitlisted'. One place to catch it, same as 428 above.
  if (res.status === 403 && data?.code === 'waitlisted' &&
      !['/waitlist', '/settings'].includes(window.location.pathname) &&
      !window.location.pathname.startsWith('/settings/') &&
      !window.location.pathname.startsWith('/i/')) {
    window.location.href = '/waitlist';
  }

  if (!res.ok) {
    const err = new Error(data.error ?? `Request failed (${res.status})`);
    err.status = res.status;
    err.data   = data;
    throw err;
  }

  return data;
}

export const api = {
  get:    (path, opts) => request(path, opts),
  post:   (path, body) => request(path, { method: 'POST',   body }),
  put:    (path, body) => request(path, { method: 'PUT',    body }),
  patch:  (path, body) => request(path, { method: 'PATCH',  body }),
  delete: (path, body) => request(path, { method: 'DELETE', body }),
  getImage: (path, signal) => request(path, { binary: true, signal }),
};

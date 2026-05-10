const TOKEN_KEY = 'mra_token';
const USER_KEY = 'mra_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser() {
  const raw = localStorage.getItem(USER_KEY);
  return raw ? JSON.parse(raw) : null;
}

export function saveSession({ token, user }) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function request(method, url, body) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    const msg = data?.error || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

export const api = {
  signup: (email, password, name) =>
    request('POST', '/api/auth/signup', { email, password, name }),
  login: (email, password) => request('POST', '/api/auth/login', { email, password }),
  state: () => request('GET', '/api/chat/state'),
  send: (content) => request('POST', '/api/chat/message', { content }),
  approve: (id) => request('POST', `/api/chat/approve/${id}`),
  reject: (id) => request('POST', `/api/chat/reject/${id}`),
  markReplied: (id) => request('POST', `/api/chat/mark-replied/${id}`),
  runReminders: () => request('POST', '/api/chat/run-reminders'),
  requests: () => request('GET', '/api/chat/requests'),
  health: () => request('GET', '/api/health'),
};

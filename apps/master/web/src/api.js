const TOKEN_KEY = 'opshub_token';
let token = sessionStorage.getItem(TOKEN_KEY) ?? '';
let onUnauthorized = () => {};

export const getToken = () => token;
export function setToken(t) {
  token = t ?? '';
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Không kết nối được Master');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) onUnauthorized();
    throw new ApiError(res.status, data.error, data.message ?? `Lỗi ${res.status}`);
  }
  return data;
}

export async function checkToken(t) {
  const res = await fetch('/api/state', { headers: { authorization: `Bearer ${t}` } }).catch(() => null);
  if (!res) throw new ApiError(0, 'network', 'Không kết nối được Master');
  if (res.status === 401) throw new ApiError(401, 'unauthorized', 'Sai admin token');
  if (!res.ok) throw new ApiError(res.status, 'error', `Lỗi ${res.status}`);
}

export async function tryDevLogin() {
  try {
    const res = await fetch('/api/dev-login');
    if (!res.ok) return null;
    const body = await res.json();
    return typeof body.token === 'string' && body.token ? body.token : null;
  } catch {
    return null;
  }
}

export async function apiUpload(path, file) {
  let res;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${token}` },
      body: file,
    });
  } catch {
    throw new ApiError(0, 'network', 'Không kết nối được Master');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) onUnauthorized();
    throw new ApiError(res.status, data.error, data.message ?? `Lỗi ${res.status}`);
  }
  return data;
}

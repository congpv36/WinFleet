let onAuthProblem = () => {};
export const setAuthProblemHandler = (fn) => (onAuthProblem = fn);

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const AUTH_CODES = ['unauthorized', 'forbidden', 'password_change_required'];

async function request(path, options) {
  let res;
  try {
    res = await fetch(path, { credentials: 'same-origin', ...options });
  } catch {
    throw new ApiError(0, 'network', 'Không kết nối được Master');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (AUTH_CODES.includes(data.error)) onAuthProblem(data.error);
    throw new ApiError(res.status, data.error, data.message ?? `Lỗi ${res.status}`);
  }
  return data;
}

export const api = (path, { method = 'GET', body } = {}) =>
  request(path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

export const apiUpload = (path, file) => request(path, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file });

export const PROTOCOL_VERSION = 1;

export const FINAL_STATUSES = ['ok', 'fail', 'needs_human'];

export const CLOSE = {
  HELLO_TIMEOUT: 4001,
  BAD_JSON: 4002,
  HELLO_REQUIRED: 4003,
  AUTH_FAILED: 4004,
  REPLACED: 4005,
  STALE: 4006,
  REVOKED: 4007,
};

export const UPDATE_STATES = ['pending', 'draining', 'downloading', 'ready', 'done', 'failed'];
export const UPDATE_BUSY_STATES = ['draining', 'downloading', 'ready'];
export const EXIT_UPDATE = 10;

const MAC_RE = /^[0-9a-f]{12}$/;

export function normalizeMac(input) {
  const hex = String(input ?? '')
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '');
  if (!MAC_RE.test(hex)) return null;
  return hex.match(/.{2}/g).join(':');
}

function validateLoginParams(params) {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    return { ok: false, error: 'params phải là object' };
  }
  const username = typeof params.username === 'string' ? params.username.trim() : '';
  if (!username || username.length > 100 || /[\r\n]/.test(username)) {
    return { ok: false, error: 'username phải là chuỗi 1-100 ký tự, không xuống dòng' };
  }
  if (typeof params.password !== 'string' || !params.password || params.password.length > 200) {
    return { ok: false, error: 'password phải là chuỗi 1-200 ký tự' };
  }
  const out = { username, password: params.password };
  if (params.dryRun !== undefined) {
    if (typeof params.dryRun !== 'boolean') return { ok: false, error: 'dryRun phải là true/false' };
    out.dryRun = params.dryRun;
  }
  return { ok: true, params: out };
}

export const TASK_CATALOG = {
  'net.mac.read': {
    title: 'Đọc địa chỉ MAC (chỉ đọc)',
    readOnly: true,
    validate(params = {}) {
      if (params === null || typeof params !== 'object' || Array.isArray(params)) {
        return { ok: false, error: 'params phải là object' };
      }
      const out = {};
      if (params.nameFilter !== undefined) {
        if (typeof params.nameFilter !== 'string' || params.nameFilter.length > 100) {
          return { ok: false, error: 'nameFilter phải là chuỗi tối đa 100 ký tự' };
        }
        try {
          new RegExp(params.nameFilter, 'i');
        } catch {
          return { ok: false, error: 'nameFilter không phải regex hợp lệ' };
        }
        out.nameFilter = params.nameFilter;
      }
      if (params.includeInternal !== undefined) {
        if (typeof params.includeInternal !== 'boolean') {
          return { ok: false, error: 'includeInternal phải là true/false' };
        }
        out.includeInternal = params.includeInternal;
      }
      if (params.expect !== undefined) {
        if (!Array.isArray(params.expect) || params.expect.length === 0 || params.expect.length > 16) {
          return { ok: false, error: 'expect phải là mảng 1-16 địa chỉ MAC' };
        }
        const macs = [];
        for (const m of params.expect) {
          const n = normalizeMac(m);
          if (!n) return { ok: false, error: `MAC không hợp lệ: ${String(m).slice(0, 40)}` };
          macs.push(n);
        }
        out.expect = macs;
      }
      return { ok: true, params: out };
    },
  },

  'app.playwin.login': {
    title: 'Mở và đăng nhập PlayWin',
    readOnly: false,
    secretParams: ['password'],
    validate: (params = {}) => validateLoginParams(params),
  },

  'app.playwin.settings.read': {
    title: 'PlayWin: đọc bộ setting đang chạy',
    readOnly: false,
    secretParams: ['password'],
    validate: (params = {}) => validateLoginParams(params),
  },

  'app.playwin_public.login_quit': {
    title: 'PlayWin: đăng nhập, vào màn hình chính, thoát app',
    readOnly: false,
    secretParams: ['password'],
    validate: (params = {}) => validateLoginParams(params),
  },

  'app.runningwin2.account': {
    title: 'RunningWin2: đăng nhập, lấy thông tin tài khoản',
    readOnly: false,
    secretParams: ['password'],
    validate: (params = {}) => validateLoginParams(params),
  },

  'app.speedwin.login_quit': {
    title: 'SpeedWin-Internal: đăng nhập, vào màn hình chính, thoát app',
    readOnly: false,
    secretParams: ['password'],
    validate: (params = {}) => validateLoginParams(params),
  },

  'app.speedwin_public.login_quit': {
    title: 'SpeedWin: đăng nhập, vào màn hình chính, thoát app',
    readOnly: false,
    secretParams: ['password'],
    validate: (params = {}) => validateLoginParams(params),
  },

  'web.viva88.credit': {
    title: 'Viva88: đăng nhập, lấy credit, đăng xuất',
    readOnly: false,
    secretParams: ['password'],
    validate: (params = {}) => validateLoginParams(params),
  },
};

export function splitSecretParams(type, params) {
  const names = TASK_CATALOG[type]?.secretParams ?? [];
  const publicParams = { ...params };
  const secrets = {};
  for (const n of names) {
    if (n in publicParams) {
      secrets[n] = publicParams[n];
      publicParams[n] = '***';
    }
  }
  return { publicParams, secrets };
}

export function validateParams(type, params) {
  const task = TASK_CATALOG[type];
  if (!task) return { ok: false, error: `loại tác vụ không được hỗ trợ: ${String(type).slice(0, 60)}` };
  return task.validate(params ?? {});
}

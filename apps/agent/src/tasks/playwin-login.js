import { SESSION_TIMEOUT_MS, withElectronApp } from './electron-session.js';
import { PLAYWIN } from './playwin-app.js';

export const playwinLogin = {
  type: 'app.playwin.login',
  app: PLAYWIN.id,
  needsDesktop: true,
  timeoutMs: SESSION_TIMEOUT_MS,
  run: (params, ctx = {}) => withElectronApp(PLAYWIN, params, ctx),
};

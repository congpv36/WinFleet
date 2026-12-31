import { createLoginQuitTask } from './electron-login-quit.js';
import { SPEEDWIN, SPEEDWIN_PUBLIC } from './speedwin-app.js';

export const speedwinLoginQuit = createLoginQuitTask('app.speedwin.login_quit', SPEEDWIN);
export const speedwinPublicLoginQuit = createLoginQuitTask('app.speedwin_public.login_quit', SPEEDWIN_PUBLIC);

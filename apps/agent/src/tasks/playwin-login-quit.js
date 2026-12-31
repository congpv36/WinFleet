import { createLoginQuitTask } from './electron-login-quit.js';
import { PLAYWIN_PUBLIC } from './playwin-app.js';

export const playwinPublicLoginQuit = createLoginQuitTask('app.playwin_public.login_quit', PLAYWIN_PUBLIC);

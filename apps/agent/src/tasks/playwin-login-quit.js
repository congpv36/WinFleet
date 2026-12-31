import { createLoginQuitTask } from './electron-login-quit.js';
import { PLAYWIN } from './playwin-app.js';

export const playwinPublicLoginQuit = createLoginQuitTask('app.playwin_public.login_quit', PLAYWIN);

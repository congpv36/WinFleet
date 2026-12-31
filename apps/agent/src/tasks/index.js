import { netMacRead } from './net-mac-read.js';
import { playwinLogin } from './playwin-login.js';
import { playwinPublicLoginQuit } from './playwin-login-quit.js';
import { playwinSettingsRead } from './playwin-settings-read.js';
import { runningwin2Account } from './runningwin2-account.js';
import { speedwinLoginQuit, speedwinPublicLoginQuit } from './speedwin-login-quit.js';
import { viva88Credit } from './viva88-credit.js';

export const builtinTasks = {
  [netMacRead.type]: netMacRead,
  [playwinLogin.type]: playwinLogin,
  [playwinPublicLoginQuit.type]: playwinPublicLoginQuit,
  [playwinSettingsRead.type]: playwinSettingsRead,
  [runningwin2Account.type]: runningwin2Account,
  [speedwinLoginQuit.type]: speedwinLoginQuit,
  [speedwinPublicLoginQuit.type]: speedwinPublicLoginQuit,
  [viva88Credit.type]: viva88Credit,
};

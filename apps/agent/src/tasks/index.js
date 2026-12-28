import { netMacRead } from './net-mac-read.js';
import { playwinLogin } from './playwin-login.js';
import { runningwin2Account } from './runningwin2-account.js';
import { viva88Credit } from './viva88-credit.js';

export const builtinTasks = {
  [netMacRead.type]: netMacRead,
  [playwinLogin.type]: playwinLogin,
  [runningwin2Account.type]: runningwin2Account,
  [viva88Credit.type]: viva88Credit,
};

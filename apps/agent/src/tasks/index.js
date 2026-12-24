import { netMacRead } from './net-mac-read.js';
import { playwinLogin } from './playwin-login.js';
import { viva88Credit } from './viva88-credit.js';

export const builtinTasks = {
  [netMacRead.type]: netMacRead,
  [playwinLogin.type]: playwinLogin,
  [viva88Credit.type]: viva88Credit,
};

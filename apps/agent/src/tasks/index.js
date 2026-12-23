import { netMacRead } from './net-mac-read.js';
import { playwinLogin } from './playwin-login.js';
import { viva88Credit } from './viva88-credit.js';

/**
 * Sổ đăng ký tác vụ của agent (whitelist). Agent KHÔNG có đường chạy lệnh tùy ý:
 * chỉ loại nào có trong đây VÀ có trong TASK_CATALOG của shared mới được chạy.
 */
export const builtinTasks = {
  [netMacRead.type]: netMacRead,
  [playwinLogin.type]: playwinLogin,
  [viva88Credit.type]: viva88Credit,
};

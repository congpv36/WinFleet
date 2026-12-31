import { locateElectronApp } from './electron-locate.js';

const LOCATE = { name: 'PlayWin', editions: ['PlayWin'], envVar: 'OPSHUB_PLAYWIN_EXE', configKey: 'playwinExe' };

export const locatePlaywin = (options) => locateElectronApp(LOCATE, options);
export const PLAYWIN = { id: 'playwin', name: 'PlayWin', reported: true, locate: locatePlaywin };

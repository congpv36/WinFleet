import { locateElectronApp } from './electron-locate.js';

const LOCATE = { name: 'PlayWin', editions: ['PlayWin-Internal', 'PlayWin'], envVar: 'OPSHUB_PLAYWIN_EXE', configKey: 'playwinExe' };

export const locatePlaywin = (options) => locateElectronApp(LOCATE, options);
export const PLAYWIN = { id: 'playwin', name: 'PlayWin', reported: true, locate: locatePlaywin };

const LOCATE_PUBLIC = { name: 'PlayWin', editions: ['PlayWin'], envVar: 'OPSHUB_PLAYWIN_PUBLIC_EXE', configKey: 'playwinPublicExe' };

export const locatePlaywinPublic = (options) => locateElectronApp(LOCATE_PUBLIC, options);
export const PLAYWIN_PUBLIC = { id: 'playwinPublic', lock: PLAYWIN.id, name: 'PlayWin', locate: locatePlaywinPublic };

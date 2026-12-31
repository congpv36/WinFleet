import { locateElectronApp } from './electron-locate.js';

const LOCATE = { name: 'SpeedWin', label: 'SpeedWin-Internal', editions: ['SpeedWin-Internal'], envVar: 'OPSHUB_SPEEDWIN_EXE', configKey: 'speedwinExe' };

export const locateSpeedwin = (options) => locateElectronApp(LOCATE, options);
export const SPEEDWIN = { id: 'speedwin', name: 'SpeedWin-Internal', locate: locateSpeedwin };

const LOCATE_PUBLIC = { name: 'SpeedWin', editions: ['SpeedWin'], envVar: 'OPSHUB_SPEEDWIN_PUBLIC_EXE', configKey: 'speedwinPublicExe' };

export const locateSpeedwinPublic = (options) => locateElectronApp(LOCATE_PUBLIC, options);
export const SPEEDWIN_PUBLIC = { id: 'speedwinPublic', name: 'SpeedWin', locate: locateSpeedwinPublic };

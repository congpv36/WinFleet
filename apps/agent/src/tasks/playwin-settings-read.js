import { SESSION_TIMEOUT_MS, withElectronApp } from './electron-session.js';
import { PLAYWIN } from './playwin-app.js';

const MAX_LEAGUES = 500;

const GENERAL_FIELDS = [
  'profitMin', 'profitMax', 'gameType', 'betMode', 'isBetByOtherAcc',
  'schedulerRunning', 'schedulerInputRunning', 'schedulerToday', 'schedulerInputToday', 'schedulerEarly', 'schedulerInputEarly',
  'enableFirstStHalf', 'betFirstHalf', 'betFullTime', 'firstStHalfBettingForm', 'firstStHalfBettingUntil',
  'enableSecondStHalf', 'betHalfTime', 'secondStHalfBettingForm', 'secondStHalfBettingUntil',
  'bettingMode', 'amountRoundingEnabled', 'roundType', 'roundingNumber', 'enablePerMatchLimitSetting',
  'oddsLessThan', 'oddsLessThanValue', 'oddsMoreThan', 'oddsMoreThanValue',
  'gameCommissionMoreThan', 'gameCommissionMoreThanValue', 'gameCommissionLessThan', 'gameCommissionLessThanValue',
  'enableRandomizer', 'fromRandomizer', 'toRandomizer',
  'isOther', 'isBetUnderSelected', 'isBetOverSelected', 'isBetPutSelected', 'isBetEatSelected',
];
const PLATFORM_FIELDS = [
  'platform', 'isPaired', 'betAmountSetting', 'betFixedAmountValue', 'delayNormal', 'delaySameGame', 'valueRange',
  'isSwitchBySuccessCount', 'minSuccessCount', 'maxSuccessCount', 'isSwitchByCredit', 'maxCredit',
  'isRandomDelayLogin', 'minDelayLogin', 'maxDelayLogin',
  'isMatchLimitAllAccount', 'limitMethod', 'limitType', 'totalAmount', 'totalCount',
];
const PAIR_FIELDS = ['name', 'generalSetting', 'betOpposite', 'checkOdd', 'oddFrom', 'oddTo'];
const BET_KINDS = ['PK', 'Put', 'Eat', 'Over', 'Under'].flatMap((k) => [`FT_${k}`, `Half_${k}`]);

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]));
const list = (x) => (Array.isArray(x) ? x : []);

function pairSide(side) {
  const selected = {};
  for (const kind of side?.generalSetting === 'BetSelected' ? BET_KINDS : []) {
    if (!side[kind]) continue;
    const { betTo, range } = side[`${kind}_Detail`] ?? {};
    selected[kind] = {
      ...(betTo ? { lines: betTo.betAll ? 'all' : Object.keys(betTo).filter((k) => k.startsWith('hdp_') && betTo[k]).map((k) => Number(k.slice(4).replace('_', '.'))) } : {}),
      ...pick(range, ['running', 'today', 'early', 'allMinutes', 'arrayMinutes', 'checkOdd']),
    };
  }
  return {
    ...pick(side, PAIR_FIELDS),
    amountRounder: pick(side?.amountRounderSetting, ['rounder', 'roundType', 'roundValue']),
    ...(Object.keys(selected).length ? { selected } : {}),
  };
}

export function cleanSettings(raw) {
  const { setting, platforms, pairs, leagueFilter, blockLeagues, allowLeagues, leagueRandomizers } = raw;
  const scores = setting.settingScoreList;
  const names = (rows) => list(rows).slice(0, MAX_LEAGUES).map((r) => String(r.league));
  return {
    general: {
      ...pick(setting, GENERAL_FIELDS),
      proxyConfigured: !!setting.ipAddress,
      totalGoal: pick(setting.settingTotalGoal, ['enable', 'from', 'to']),
      scoreList: { enable: scores?.enable ?? 0, list: list(scores?.list).filter((s) => s.home !== '' && s.away !== '').map((s) => `${s.home}-${s.away}`) },
    },
    platforms: list(platforms).map((p) => ({ group: p.name, ...pick(p, PLATFORM_FIELDS) })),
    pairs: list(pairs).map((p) => ({ key: p.key, isValid: p.isValid, sportBook1: pairSide(p.sportBook1), sportBook2: pairSide(p.sportBook2) })),
    leagues: {
      ...pick(leagueFilter, ['filterType', 'blockMajorLeague', 'allowMajorLeague']),
      blockCount: list(blockLeagues).length,
      block: names(blockLeagues),
      allowCount: list(allowLeagues).length,
      allow: names(allowLeagues),
    },
    leagueRandomizers: list(leagueRandomizers).slice(0, MAX_LEAGUES).map((r) => pick(r, ['league', 'checked', 'fromValue', 'toValue'])),
  };
}

async function fetchSettings() {
  const get = (channel) => window.electron.ipcRenderer.invoke(channel);
  const [setting, platforms, pairs, leagueFilter, blockLeagues, allowLeagues, leagueRandomizers] = await Promise.all([
    get('GetDataSetting'),
    get('GetListSportBook'),
    get('GetListPlatformPair'),
    get('GetDataSettingLeagueFilter'),
    get('GetDataBlockLeague'),
    get('GetDataAllowLeague'),
    get('LeaguePointRandomizer'),
  ]);
  return { setting, platforms, pairs, leagueFilter, blockLeagues, allowLeagues, leagueRandomizers };
}

export const playwinSettingsRead = {
  type: 'app.playwin.settings.read',
  app: PLAYWIN.id,
  needsDesktop: true,
  timeoutMs: SESSION_TIMEOUT_MS,
  run: (params, ctx = {}) =>
    withElectronApp(PLAYWIN, params, ctx, {
      async work(app, { mainScreen }) {
        if (!mainScreen) return { status: 'fail', error: 'Đã đăng nhập nhưng PlayWin chưa vào giao diện chính, chưa đọc được setting. App vẫn được để mở.' };
        const settings = cleanSettings(await app.evaluateMain(fetchSettings));
        ctx.log?.(`PlayWin: đã đọc setting (${settings.platforms.length} nhà cái, ${settings.pairs.length} cặp)`);
        return { settings };
      },
    }),
};

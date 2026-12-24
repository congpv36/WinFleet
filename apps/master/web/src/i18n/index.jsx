import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { en } from './en.js';
import { vi } from './vi.js';
import { makeFormat } from '../lib/format.js';

export const DICTS = { vi, en };
export const LANGS = [
  { code: 'vi', label: 'Tiếng Việt', short: 'VI' },
  { code: 'en', label: 'English', short: 'EN' },
];
const KEY = 'opshub_lang';
const initialLang = () => {
  const v = localStorage.getItem(KEY);
  return DICTS[v] ? v : 'vi';
};

const lookup = (dict, key) => key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), dict);

export function translate(lang, key, vars = {}) {
  const v = lookup(DICTS[lang], key) ?? lookup(vi, key) ?? key;
  if (typeof v === 'function') return v(vars);
  return String(v).replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
}

const Ctx = createContext(null);

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(initialLang);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = useCallback((l) => {
    if (!DICTS[l]) return;
    localStorage.setItem(KEY, l);
    setLangState(l);
  }, []);
  const value = useMemo(() => {
    const d = DICTS[lang];
    const t = (key, vars) => translate(lang, key, vars);
    return {
      lang,
      setLang,
      locale: d.locale,
      t,
      fmt: makeFormat(t, d.locale),
      taskTitle: (type, fallback) => d.tasks[type] ?? fallback ?? type,
      auditLabel: (action) => d.auditActions[action] ?? action,
      errMsg: (e) => (lang === 'vi' ? e?.message : (d.errors[e?.code] ?? e?.message)) ?? '',
    };
  }, [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);

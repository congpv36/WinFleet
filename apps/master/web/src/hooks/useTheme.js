// Sáng/tối: chế độ 'system' (theo hệ điều hành, mặc định), 'light' hoặc 'dark'; lựa chọn nhớ trong localStorage.
import { useCallback, useEffect, useState } from 'react';

const KEY = 'opshub_theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');
const stored = () => {
  const v = localStorage.getItem(KEY);
  return v === 'dark' || v === 'light' ? v : null;
};
export const resolveTheme = () => stored() ?? (media().matches ? 'dark' : 'light');
export const applyTheme = (t) => document.documentElement.classList.toggle('dark', t === 'dark');

export function useTheme() {
  const [mode, setModeState] = useState(() => stored() ?? 'system');
  const [systemTheme, setSystemTheme] = useState(() => (media().matches ? 'dark' : 'light'));
  const theme = mode === 'system' ? systemTheme : mode;

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  useEffect(() => {
    const m = media();
    const onChange = () => setSystemTheme(m.matches ? 'dark' : 'light');
    m.addEventListener('change', onChange);
    return () => m.removeEventListener('change', onChange);
  }, []);

  const setMode = useCallback((m) => {
    if (m === 'light' || m === 'dark') localStorage.setItem(KEY, m);
    else localStorage.removeItem(KEY);
    setModeState(m === 'light' || m === 'dark' ? m : 'system');
  }, []);
  const toggle = useCallback(() => setMode(theme === 'dark' ? 'light' : 'dark'), [setMode, theme]);
  return { theme, mode, setMode, toggle };
}

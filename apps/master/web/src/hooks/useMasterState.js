// Lấy /api/state mỗi 2 giây. Lỗi mạng không xóa dữ liệu cũ, chỉ báo mất kết nối.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

export function useMasterState(enabled, intervalMs = 2000) {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const timer = useRef(null);
  const alive = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const s = await api('/api/state');
      if (!alive.current) return;
      setState(s);
      setError(null);
    } catch (e) {
      if (alive.current && e.status !== 401) setError(e.message);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setState(null);
      return undefined;
    }
    alive.current = true;
    const loop = async () => {
      await refresh();
      if (alive.current) timer.current = setTimeout(loop, intervalMs);
    };
    loop();
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
    };
  }, [enabled, intervalMs, refresh]);

  return { state, error, refresh };
}

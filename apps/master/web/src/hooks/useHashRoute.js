// Điều hướng theo hash (#/agents?agent=...): không cần router, tải lại trang vẫn giữ trang đang xem.
import { useCallback, useEffect, useState } from 'react';

function parse() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { path: path || '/', query: Object.fromEntries(new URLSearchParams(qs)) };
}

export function useHashRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const navigate = useCallback((path, query) => {
    const qs = query ? new URLSearchParams(query).toString() : '';
    location.hash = qs ? `${path}?${qs}` : path;
  }, []);
  return [route, navigate];
}

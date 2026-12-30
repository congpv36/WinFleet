import { AppError } from '../../common/app-error.js';

const PATH_RE = /^\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,100})(?:\/|$)/;

export interface SheetLink {
  spreadsheetId: string;
  gid: number | null;
}

export function parseSheetLink(input: unknown): SheetLink {
  const url = typeof input === 'string' && input.length <= 2000 ? URL.parse(input.trim()) : null;
  const id = url && url.protocol === 'https:' && url.hostname === 'docs.google.com' ? PATH_RE.exec(url.pathname)?.[1] : null;
  if (!url || !id) throw new AppError(400, 'invalid_sheet_link', 'Link không đúng, cần dạng https://docs.google.com/spreadsheets/d/...');
  const gid = /^\d{1,10}$/.exec(new URLSearchParams(url.hash.slice(1)).get('gid') ?? url.searchParams.get('gid') ?? '')?.[0];
  return { spreadsheetId: id, gid: gid === undefined ? null : Number(gid) };
}

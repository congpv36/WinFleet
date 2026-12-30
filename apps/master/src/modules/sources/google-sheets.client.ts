import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { auth, sheets, type sheets_v4 } from '@googleapis/sheets';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/app-error.js';
import { MasterConfig } from '../../config/master-config.js';

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const TIMEOUT_MS = 15_000;
const KEY_FILE = 'google-service-account.json';
export const MAX_ROWS = 500;
export const MAX_COLUMNS = 100;
const MAX_CHARS = 1_000_000;

export interface SheetTab {
  id: number;
  title: string;
}
export interface SheetInfo {
  title: string;
  tabs: SheetTab[];
}
interface Account {
  email: string;
  privateKey: string;
}
interface GoogleErrorBody {
  error?: string | { status?: string; details?: { reason?: string }[] };
}

const keyInvalid = (status = 409) => new AppError(status, 'google_key_invalid', 'File khóa Google không đúng, tải lại khóa JSON của tài khoản dịch vụ');
const tabNotFound = () => new AppError(404, 'sheet_tab_not_found', 'Không thấy tab đã chọn trong file, có thể tab đã bị xóa');
const tooLarge = () => new AppError(409, 'sheet_too_large', `Tab quá lớn, tối đa ${MAX_ROWS} dòng và ${MAX_COLUMNS} cột có dữ liệu`);

function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const { status, response } = e as { status?: number; response?: { data?: GoogleErrorBody } };
  const body = response?.data?.error;
  const detail = typeof body === 'object' ? body : null;
  if (typeof body === 'string') return new AppError(409, 'google_key_rejected', 'Google từ chối khóa: khóa đã bị xóa hoặc giờ máy Master bị lệch');
  if (status === 401) return new AppError(409, 'google_key_rejected', 'Google từ chối khóa: khóa đã bị xóa hoặc giờ máy Master bị lệch');
  if (status === 403 && detail?.details?.some((d) => d.reason === 'SERVICE_DISABLED')) {
    return new AppError(409, 'google_api_disabled', 'Chưa bật Google Sheets API trong dự án Google Cloud');
  }
  if (status === 403) return new AppError(409, 'sheet_not_shared', 'Chưa có quyền đọc file, hãy chia sẻ file cho email của tài khoản dịch vụ');
  if (status === 404) return new AppError(404, 'sheet_not_found', 'Không tìm thấy file, kiểm tra lại link');
  if (status === 400 && detail?.status === 'FAILED_PRECONDITION') {
    return new AppError(409, 'sheet_not_native', 'File này là Excel tải lên Drive, hãy mở và chọn Tệp > Lưu dưới dạng Google Trang tính');
  }
  if (status === 429) return new AppError(429, 'google_busy', 'Google đang giới hạn số lần đọc, thử lại sau một phút');
  return new AppError(502, 'google_unreachable', 'Không đọc được từ Google, kiểm tra mạng của máy Master rồi thử lại');
}

function trimRows(values: unknown[][]): string[][] {
  const rows = values.map((row) => {
    const cells = row.map((v) => String(v ?? ''));
    while (cells.length && !cells.at(-1)!.trim()) cells.pop();
    return cells;
  });
  while (rows.length && !rows.at(-1)!.length) rows.pop();
  return rows;
}

function parseKey(value: unknown, status = 409): Account {
  const key = (value ?? {}) as Record<string, unknown>;
  if (key.type !== 'service_account' || typeof key.client_email !== 'string' || typeof key.private_key !== 'string') throw keyInvalid(status);
  try {
    crypto.createPrivateKey(key.private_key);
  } catch {
    throw keyInvalid(status);
  }
  return { email: key.client_email, privateKey: key.private_key };
}

@Injectable()
export class GoogleSheetsClient {
  private readonly keyFile: string;

  constructor(private readonly config: MasterConfig) {
    this.keyFile = path.join(config.dataDir, KEY_FILE);
  }

  private async account(): Promise<Account> {
    let raw: string;
    try {
      raw = await fs.readFile(this.keyFile, 'utf8');
    } catch (e) {
      if ((e as { code?: string }).code !== 'ENOENT') throw keyInvalid();
      throw new AppError(409, 'google_key_missing', 'Chưa có file khóa Google trên máy Master');
    }
    let key: unknown;
    try {
      key = JSON.parse(raw);
    } catch {
      throw keyInvalid();
    }
    return parseKey(key);
  }

  async saveKey(value: unknown): Promise<string> {
    const account = parseKey(value, 400);
    try {
      await this.client(account).authorize();
    } catch (e) {
      throw this.explain(e);
    }
    const temp = `${this.keyFile}.${crypto.randomUUID()}.tmp`;
    try {
      await fs.mkdir(path.dirname(this.keyFile), { recursive: true });
      await fs.writeFile(temp, JSON.stringify({ type: 'service_account', client_email: account.email, private_key: account.privateKey }, null, 2), { mode: 0o600, flag: 'wx' });
      await fs.rename(temp, this.keyFile);
    } finally {
      await fs.rm(temp, { force: true });
    }
    return account.email;
  }

  async status(): Promise<{ email: string | null; error: string | null }> {
    try {
      return { email: (await this.account()).email, error: null };
    } catch (e) {
      return { email: null, error: (e as AppError).code };
    }
  }

  private client({ email, privateKey }: Account) {
    const fetchImplementation = this.config.googleFetch;
    return new auth.JWT({
      email,
      key: privateKey,
      scopes: [SCOPE],
      transporterOptions: { timeout: TIMEOUT_MS, ...(fetchImplementation ? { fetchImplementation } : {}) },
    });
  }

  private explain(e: unknown): AppError {
    const err = toAppError(e);
    if (err.code === 'google_unreachable') this.config.log(`Đọc Google Sheet lỗi: ${(e as Error)?.message ?? 'không rõ'}`);
    return err;
  }

  private async call<T>(run: (api: sheets_v4.Sheets) => Promise<T>): Promise<T> {
    const client = this.client(await this.account());
    try {
      return await run(sheets({ version: 'v4', auth: client, timeout: TIMEOUT_MS }));
    } catch (e) {
      throw this.explain(e);
    }
  }

  private async describe(api: sheets_v4.Sheets, spreadsheetId: string) {
    const { data } = await api.spreadsheets.get({ spreadsheetId, fields: 'properties.title,sheets.properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount))' });
    const tabs = (data.sheets ?? []).flatMap(({ properties: p }) =>
      p && (p.sheetType ?? 'GRID') === 'GRID' ? [{ id: p.sheetId ?? 0, title: p.title ?? '', columns: p.gridProperties?.columnCount ?? 1, rows: p.gridProperties?.rowCount ?? 1 }] : [],
    );
    return { title: data.properties?.title ?? '', tabs };
  }

  inspect(spreadsheetId: string): Promise<SheetInfo> {
    return this.call(async (api) => {
      const { title, tabs } = await this.describe(api, spreadsheetId);
      return { title, tabs: tabs.map(({ id, title: name }) => ({ id, title: name })) };
    });
  }

  read(spreadsheetId: string, sheetId: number): Promise<{ title: string; sheetTitle: string; rows: string[][] }> {
    return this.call(async (api) => {
      const { title, tabs } = await this.describe(api, spreadsheetId);
      const tab = tabs.find((x) => x.id === sheetId);
      if (!tab) throw tabNotFound();
      const lastRow = Math.min(tab.rows, MAX_ROWS + 1);
      const lastColumn = Math.min(tab.columns, MAX_COLUMNS + 1);
      const range = `'${tab.title.replaceAll("'", "''")}'!R1C1:R${lastRow}C${lastColumn}`;
      const { data } = await api.spreadsheets.values.get({ spreadsheetId, range, majorDimension: 'ROWS', valueRenderOption: 'FORMATTED_VALUE' });
      const rows = trimRows(data.values ?? []);
      if (rows.length > MAX_ROWS || rows.some((r) => r.length > MAX_COLUMNS) || JSON.stringify(rows).length > MAX_CHARS) throw tooLarge();
      return { title, sheetTitle: tab.title, rows };
    });
  }
}

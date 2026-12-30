import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import type { JsonBody } from '../../common/body.js';
import { isUniqueViolation } from '../../common/error.filter.js';
import { cleanJson, isUuid } from '../../common/text.js';
import { AuditService } from '../audit/audit.service.js';
import { GoogleSheetsClient } from './google-sheets.client.js';
import { parseSheetLink } from './sheet-link.js';
import { DataSourceSheet } from './source.entity.js';

const MAX_SOURCES = 20;
const notFound = () => new AppError(404, 'source_not_found', 'Không tìm thấy nguồn dữ liệu');

@Injectable()
export class SourcesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly google: GoogleSheetsClient,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const [account, sources] = await Promise.all([this.google.status(), this.ds.manager.find(DataSourceSheet, { order: { createdAt: 'ASC' } })]);
    return { account, sources };
  }

  async setKey(body: JsonBody, actor: string) {
    const previous = (await this.google.status()).email;
    const email = await this.google.saveKey(body.key);
    await this.audit.write(actor, 'source.key_update', { email, previous });
    return this.google.status();
  }

  async get(id: string): Promise<DataSourceSheet> {
    const row = isUuid(id) ? await this.ds.manager.createQueryBuilder(DataSourceSheet, 's').addSelect('s.rows').where('s.id = :id', { id }).getOne() : null;
    if (!row) throw notFound();
    return row;
  }

  async inspect(body: JsonBody) {
    const { spreadsheetId, gid } = parseSheetLink(body.url);
    const info = await this.google.inspect(spreadsheetId);
    return { ...info, selected: info.tabs.some((x) => x.id === gid) ? gid : (info.tabs[0]?.id ?? null) };
  }

  async create(body: JsonBody, actor: string): Promise<DataSourceSheet> {
    const { spreadsheetId } = parseSheetLink(body.url);
    const sheetId = body.sheetId;
    if (typeof sheetId !== 'number' || !Number.isInteger(sheetId) || sheetId < 0 || sheetId > 2_147_483_647) throw new AppError(400, 'invalid_sheet_tab', 'Chưa chọn tab');
    if ((await this.ds.manager.count(DataSourceSheet)) >= MAX_SOURCES) throw new AppError(409, 'too_many_sources', `Tối đa ${MAX_SOURCES} nguồn dữ liệu`);
    const { title, sheetTitle, rows } = await this.google.read(spreadsheetId, sheetId);
    const id = crypto.randomUUID();
    const now = Date.now();
    try {
      await this.ds.manager.insert(DataSourceSheet, { id, spreadsheetId, sheetId, title, sheetTitle, rows, rowCount: rows.length, syncedAt: now, createdBy: actor, createdAt: now });
    } catch (e) {
      throw isUniqueViolation(e) ? new AppError(409, 'source_exists', 'Tab này đã được thêm rồi') : e;
    }
    await this.audit.write(actor, 'source.create', { sourceId: id, name: `${title} / ${sheetTitle}`, rows: rows.length });
    return this.get(id);
  }

  async sync(id: string, actor: string) {
    const old = await this.get(id);
    try {
      const { title, sheetTitle, rows } = await this.google.read(old.spreadsheetId, old.sheetId);
      const changed = JSON.stringify(cleanJson(rows)) !== JSON.stringify(old.rows);
      const done = await this.ds.manager.update(DataSourceSheet, { id }, { title, sheetTitle, rows, rowCount: rows.length, syncedAt: Date.now(), lastError: null, lastErrorAt: null });
      if (!done.affected) throw notFound();
      await this.audit.write(actor, 'source.sync', { sourceId: id, name: `${title} / ${sheetTitle}`, rows: rows.length, changed });
      return { changed, source: await this.get(id) };
    } catch (e) {
      if (e instanceof AppError && e.code !== 'source_not_found') await this.ds.manager.update(DataSourceSheet, { id }, { lastError: e.code, lastErrorAt: Date.now() });
      throw e;
    }
  }

  async remove(id: string, actor: string): Promise<void> {
    const row = await this.get(id);
    await this.ds.manager.delete(DataSourceSheet, { id });
    await this.audit.write(actor, 'source.delete', { sourceId: id, name: `${row.title} / ${row.sheetTitle}` });
  }
}

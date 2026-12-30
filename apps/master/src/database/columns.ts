import { Column, type ColumnOptions } from 'typeorm';
import { cleanJson } from '../common/text.js';

const time = {
  to: (v: number | null | undefined) => (typeof v === 'number' ? new Date(v) : v),
  from: (v: Date | null) => (v instanceof Date ? v.getTime() : v),
};
const json = { to: (v: unknown) => cleanJson(v), from: (v: unknown) => v };

export const TimeColumn = (o: ColumnOptions = {}) => Column({ type: 'timestamptz', precision: 3, transformer: time, ...o });
export const JsonColumn = (o: ColumnOptions = {}) => Column({ type: 'jsonb', transformer: json, ...o });
export const TextColumn = (o: ColumnOptions = {}) => Column({ type: 'text', ...o });

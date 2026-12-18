import { z } from 'zod';

export const ID_PATTERN = /^[A-Za-z0-9-]{1,40}$/;
export const FILE_ID_PATTERN = /^[a-z0-9-]{1,40}$/;
export const PERIOD_KEY_PATTERN = /^(?:\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?|\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3]))$/;
export const SHA256_PATTERN = /^[a-f0-9]{64}$/;

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '期望 YYYY-MM-DD');
export const isoDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/, '期望 ISO 8601 UTC 时刻');

export const id = z.string().regex(ID_PATTERN, 'id 仅允许 A-Z a-z 0-9 -，长度 1–40');
export const fileId = z.string().regex(FILE_ID_PATTERN, '文件 id 仅允许小写字母/数字/连字符，长度 1–40');

export const boundedText = (max: number) => z.string().min(1).max(max);
export const optionalText = (max: number) => z.string().max(max).nullable();

export const sourceKind = z.enum(['api', 'crawl', 'manual']);

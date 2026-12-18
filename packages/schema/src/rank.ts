import { z } from 'zod';
import { boundedText, fileId, isoDate, optionalText, sourceKind } from './common.ts';
import { isValidDayKey, isValidPeriodKey, isValidRecordPeriodKey, periodTypeOfKey, type RecordPeriodType } from './period.ts';

const rankRecordObject = z.strictObject({
  boardId: fileId,
  platformBookId: boundedText(40),
  bookId: fileId.nullable(),
  platformTitle: optionalText(120),
  platformAuthorId: z.string().max(40).nullable(),
  platformAuthorName: optionalText(60),
  platformCategory: z.array(boundedText(40)),
  platformStatus: z.enum(['serializing', 'completed', 'unknown']),
  periodType: z.enum(['day', 'month', 'week', 'unknown']),
  periodKey: z.string().min(1).max(12).nullable(),
  rank: z.number().int().positive().nullable(),
  rankBucket: z.enum(['top10', 'top100']).nullable(),
  metricKey: z.string().max(60).nullable(),
  metricValue: z.number().int().nullable(),
  capturedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/),
  sourceKind,
  sourceUrl: z.string().max(300).nullable(),
});

export const rankRecordSchema = rankRecordObject.superRefine((record, ctx) => {
  if (!isValidRecordPeriodKey(record.periodType as RecordPeriodType, record.periodKey)) {
    ctx.addIssue({
      code: 'custom',
      path: ['periodKey'],
      message:
        record.periodType === 'unknown'
          ? '滚动/无周期榜记录的期号必须为 null'
          : `期号格式或日历不合法：${record.periodType} 期望 ${
              record.periodType === 'month' ? 'YYYY-MM' : record.periodType === 'day' ? 'YYYY-MM-DD' : 'YYYY-Www'
            }`,
    });
  }
  if (record.rank === null && record.rankBucket === null) {
    ctx.addIssue({ code: 'custom', path: ['rank'], message: 'rank 与 rankBucket 至少一个非空' });
  }
  if (record.rank !== null && record.rankBucket !== null) {
    ctx.addIssue({ code: 'custom', path: ['rankBucket'], message: 'rank 非空时 rankBucket 必须为 null' });
  }
});

export const rankFileSchema = z
  .strictObject({
    boardId: fileId,
    periodKey: z.string().min(1).max(12).nullable(),
    snapshotDate: isoDate.nullable().default(null),
    records: z.array(rankRecordSchema),
  })
  .superRefine((file, ctx) => {
    const hasPeriod = file.periodKey !== null;
    const hasSnapshotDate = file.snapshotDate !== null;
    if (hasPeriod === hasSnapshotDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['periodKey'],
        message: 'periodKey 与 snapshotDate 必须恰好一个非空',
      });
    }
    if (hasPeriod && !isValidPeriodKey(file.periodKey as string)) {
      ctx.addIssue({
        code: 'custom',
        path: ['periodKey'],
        message: '期号格式或日历不合法：期望真实日历日或合法 ISO 周',
      });
    }
    if (hasSnapshotDate && !isValidDayKey(file.snapshotDate as string)) {
      ctx.addIssue({
        code: 'custom',
        path: ['snapshotDate'],
        message: '快照日期不合法：期望真实日历日 YYYY-MM-DD',
      });
    }
    const expectedType = hasPeriod ? periodTypeOfKey(file.periodKey as string) : null;
    for (const [index, record] of file.records.entries()) {
      if (hasPeriod) {
        if (record.periodKey !== file.periodKey) {
          ctx.addIssue({
            code: 'custom',
            path: ['records', index, 'periodKey'],
            message: '记录期号与文件名不一致',
          });
        }
        if (expectedType !== null && record.periodType !== expectedType) {
          ctx.addIssue({
            code: 'custom',
            path: ['records', index, 'periodType'],
            message: '记录周期类型与文件期号不一致',
          });
        }
      } else if (hasSnapshotDate && (record.periodType !== 'unknown' || record.periodKey !== null)) {
        ctx.addIssue({
          code: 'custom',
          path: ['records', index, 'periodType'],
          message: '无期号快照的记录周期必须为 unknown 且期号为 null',
        });
      }
    }
  });

export type RankRecord = z.infer<typeof rankRecordSchema>;
export type RankFile = z.infer<typeof rankFileSchema>;

# 任务卡片

### T01 切章报告忽略书名页眉告警
- **目标**：首个章节标题前唯一的书名页眉行（如 `《诡秘之主》`）不触发区间外 warning；其余区间外字符仍告警并列出最多 5 条行号与原文片段（文案不含内部字段名），剔除页眉后的占比超容差时额外列出候选行；`chars.unassignedNonWhitespace` 保留实际值，样本/章节/指纹与 `splitRuleVersion` 不变
- **改动范围**：`scripts/split/pipeline.ts`（必要时 `scripts/split/titles.ts`）、`scripts/split/self-test.ts`；不改 raw 清洗、数据与 schema
- **依赖**：无
- **验收**：
  1. `pnpm data:split:test` 全绿，覆盖：书名页眉单行不告警且 `chars.unassignedNonWhitespace` 仍计入；页眉与额外区间外行共存仍告警；普通区间外 warning 含行号与片段且不出现 `splitPolicy`/`excludedLines` 字面；超容差额外列候选行；章节与指纹不变、`splitRuleVersion` 仍为 `split-v3`
  2. `pnpm data:check:test` 与 `pnpm --filter ./apps/admin test` 全绿；用 `runSplit` 只读重跑 `data/raw-novel/qidian-1010868264.txt` 不再输出「章节区间外」warning，`qidian-1041637443.txt` 仍无 warning
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/10-pipeline.md#6-判据`、`docs/design/config.md#切章`、`docs/design/test.md#切章判据`

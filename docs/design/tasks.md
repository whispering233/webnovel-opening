# 任务卡片

清单约定见仓库根 [`AGENTS.md`](../../AGENTS.md)「任务卡片」。

### T05 历史榜单回填与零 diff 验证
- **目标**：事实源补齐 `2025-01` 至 `2026-11` 共 23 期起点月票榜 top100 快照，并完成同轮重抓零 diff 验证。
- **改动范围**：`data/library/ranks/qidian-monthly-ticket-*.json`（仅榜单快照）。不改代码与文档。
- **依赖**：无
- **验收**：
  1. `data/library/ranks/` 存在 2025-01..2025-12（12 期）与 2026-01..2026-11（11 期）各 100 条快照；`pnpm data:check --ci` 通过
  2. 立即重跑 `pnpm data:ranks --board qidian-monthly-ticket --period 2026-11 --top 100`：退出码 0 且 `git diff --quiet -- data/library/ranks/qidian-monthly-ticket-2026-11.json` 为真（零 diff）
  3. 全程手动单次并遵守 20 次/分；不使用 `--force-shrink`；任一期连续失败两次立即停止并在任务报告记录期号与原因
- **回滚**：`git revert <sha>`；删除新增榜单快照文件即可，无其他数据迁移
- **参考**：`docs/design/10-pipeline.md` §8.2、§8.2.3；`docs/research/10-data-sources.md` §3.1.1

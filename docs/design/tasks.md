# 任务卡片

清单约定见仓库根 [`AGENTS.md`](../../AGENTS.md)「任务卡片」。

### T06 修复浏览器采集输出 UTF-8 分块解码
- **目标**：无头浏览器 stdout/stderr 按完整字节流解码，多字节字符跨 chunk 不再产生 `U+FFFD`；采集结果与重抓幂等不再被随机乱码破坏。
- **改动范围**：`scripts/collect/browser.ts`、`scripts/collect/self-test.ts`、`docs/design/10-pipeline.md`；不改数据快照、schema、后台接口。
- **依赖**：无
- **验收**：
  1. `pnpm data:collect:test` 全绿，新增用例构造跨 chunk 的多字节字符（如「中」拆成多个字节块）并断言完整还原且无 `U+FFFD`
  2. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test` 全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/10-pipeline.md` §1、§8.2.1

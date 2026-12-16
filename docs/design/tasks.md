# 任务卡片

当前无待执行卡片。新一轮任务卡片按设计文档拆分；`docs/db/` 与 `packages/schema` 的变更必须在同一 commit 完成。任务卡片只由主会话修改。

## 并行与依赖说明

- 当前无待执行卡片。
- 任何情况下修改 `packages/schema` 的 commit 必须同步包含 `docs/db/` 对应改动。

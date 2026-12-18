# 任务卡片

任务卡片规则见根目录 [`AGENTS.md`](../../AGENTS.md)。以下为当前批次待执行卡片。

### T05 后台榜单页多周期与手动录入表单
- **目标**：后台榜单页所有已登记周期榜按 `periodType` 显示期号选择器（`collectible` 只控制采集按钮），rolling/unknown 统一当前日期快照；选择记忆支持 `YYYY-MM`/`YYYY-MM-DD`/`YYYY-Www`/null 与默认规则；非采集榜已有快照时正常展示/搜索/抓取书目；提供页内整期手动录入表单（逐行增删、校验、`PUT /ranks/manual` 保存、自动绑定结果与刷新）；按书历史使用快照日期轴并显示记录 `snapshotDate`。
- **改动范围**：`apps/admin/src/web/api.ts`、`apps/admin/src/web/components/ranks/**`（含新增手动录入表单组件及单测）、`apps/admin/src/web/pages/RanksPage.tsx`（文案如需）；不改服务端、schema、scripts。
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/admin build` 全绿；`rank-selection` 测试覆盖 month/day/week 格式与上限、rolling/unknown `period=null`、非采集周期榜保留 `period`、默认期规则、非法值/读取异常回退。
  2. 新增手动录入表单纯校验与提交测试覆盖：必填项、名次/仅上榜二选一、重复平台书号/名次拦截、分类标签与三态连载状态、成功保存后调用 `PUT /ranks/manual`、刷新当前快照并提示绑定结果；非采集榜空快照显示中性空态、有手动快照后可搜索与抓取书目数据。
  3. `rank-history-chart` 测试覆盖无期号记录用 `snapshotDate` 作为快照键、历史图完整快照日期轴与明细表显示采集日期；UI 源码检查确认周期选择器按 `periodType` 显示、滚动/无周期显示当前日期并注明无固定周期、`collectible` 不控制期号选择器。
- **回滚**：`git revert <sha>`；仅前端页面与交互，无数据迁移。
- **参考**：`docs/design/30-admin.md#排行榜`、`docs/api/10-api-admin.md#put-ranksmanual`、`docs/design/test.md` 手工验收 9

### T06 起点多榜来源核实与采集适配
- **目标**：先以真实无头浏览器核实起点其余已登记榜（畅销、阅读指数、签约新书等）的页面结构、分页与周期口径；按核实结果调整 `platforms.json` 的 `periodType`/`sourceUrlTemplate` 与可采集清单；将采集器从起点月票单榜硬编码抽象为来源适配器，支持多周期与 rolling/unknown 当前日期快照、通用收缩保护/幂等/自动绑定；未核实或不可稳定采集的榜保持不可采集。
- **改动范围**：`scripts/collect/qidian-rank.ts`、`scripts/collect/collect.ts`、`scripts/collect/ranks.ts`、`scripts/collect/config.ts`、`scripts/collect/self-test.ts`、`scripts/collect/fixtures/**`、`data/library/platforms.json`（仅核实后的元数据变更）、`apps/admin/src/server/rank-service.ts` 与 `apps/admin/src/server/app.test.ts`（仅采集器/collectible 对接与错误映射）；不改 admin web、packages/schema。
- **依赖**：无
- **验收**：
  1. 交付说明记录每个起点候选榜的核实结果（页面 URL、分页、周期口径、是否可采集）；同一端点连续失败 2 次即停止探测并记录结论；`platforms.json` diff 只包含核实后的 `periodType`/`sourceUrlTemplate` 等配置变更，仅当前/本周口径的榜改配 `rolling`/`unknown` 或保持不可采集，不写入不可靠数据。
  2. `pnpm typecheck`、`pnpm data:collect:test`、`pnpm --filter ./apps/admin test` 全绿；fixture 自测覆盖多榜页面解析、多周期文件键与上限、rolling/unknown 当前日期快照、零 diff/收缩保护/自动绑定、非可采集榜返回 1001；CI 测试完全离线不访问外网、不启动真浏览器。
  3. `pnpm data:check --ci` 全绿；`GET /ranks` 的 `collectible` 仅对已核实且适配就绪的榜为 `true`，不可采集榜仍可手动录入且不返回假数据。
- **回滚**：`git revert <sha>`；恢复 `platforms.json` 配置与旧采集适配，无数据迁移。
- **参考**：`docs/design/10-pipeline.md` §8.2、`docs/db/10-db-library.md#platform_board-榜单类型`、`docs/design/30-admin.md#排行榜`、`docs/research/10-data-sources.md`

### T07 全量验证与文档状态收尾
- **目标**：同步实现状态到设计/接口文档（移除「未实现」「待实现」等实施期标记），跑通全量测试与构建矩阵，确认无残留任务卡片与文档矛盾后清理本卡。
- **改动范围**：`docs/api/00-api-index.md`、`docs/api/10-api-admin.md`、`docs/design/30-admin.md`、`docs/design/test.md`、`docs/design/tasks.md`、`README.md`、`AGENTS.md`（仅状态与文档同步，不改设计语义）；不改业务代码。
- **依赖**：T05、T06
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm data:check --ci`、`pnpm data:check:test`、`pnpm data:split:test`、`pnpm data:collect:test`、`pnpm data:raw:test`、`pnpm data:download:test`、`pnpm data:annotate:test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/admin test`、`pnpm gate:test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build` 全绿。
  2. 文档状态与实现一致：`PUT /ranks/manual` 标注已实现；30-admin 页面清单/实现范围无「待实现」残留；文档中周期、快照日期、自动绑定、导航 3 项与实现/测试一致。
  3. `docs/design/tasks.md` 中本卡完成并删除后无待执行卡片，工作区无本任务遗留临时文件。
- **回滚**：`git revert <sha>`；仅文档状态与任务清单变更，无数据迁移。
- **参考**：`docs/docs-map.md`、`docs/design/test.md`、`docs/api/00-api-index.md`

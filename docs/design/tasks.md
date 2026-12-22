# 任务卡片

## T01 维度字典评审指引与一致性护栏

- **目标**：维度与评审指引只在 `data/library/dimensions.json` 维护；`reviewGuide` 成为 schema 字段且 `data:check` 强制完整；语义必需维度与 motif `axis` 在体检/导入/保存处一致校验；数量表述不再写死。
- **改动范围**：`packages/schema/src/{dictionaries,check}.ts`、`packages/schema/fixtures/base/dimensions.json`、`data/library/dimensions.json`、`scripts/annotate/{validate,self-test}.ts`、`scripts/data-check/self-test.ts`、`apps/admin/src/server/book-validation.ts`、`apps/admin/src/server/app.test.ts`（仅维度/axis 校验用例）、`data/library/review/index.md`；不改维度集合与观测结构。
- **依赖**：无
- **验收**：
  1. `pnpm data:check --ci`、`pnpm data:check:test`、`pnpm data:annotate:test`、`pnpm --filter ./apps/admin test` 全绿；维度字典每条具备非空 `reviewGuide`（`criterion`/`evidence` 必填、`boundary` 可空），`scripts/annotate/self-test.ts` 等不经 `data:check` 的内联夹具使用 `reviewGuide: null`，`fixtures/base/dimensions.json` 补齐 7 个语义必需维度与 `reviewGuide`。
  2. `data:check` 对缺失 `reviewGuide`、缺失或类型/基数/`refTable` 不符的语义必需维度、错轴 motif（`openingTrigger` 填 event / `openingEvent` 填 trigger）报错；`scripts/annotate/validate.ts` 与 admin 保存校验同样拒绝错轴引用，并各有反例用例。
  3. `data/library/review/index.md` 不再写死维度数量；`pnpm typecheck` 通过。
- **回滚**：`git revert <sha>`；`dimensions.json` 字段与文案随同一次提交回退，无数据迁移。
- **参考**：`docs/design/40-skill.md#7-维度维护与派生`、`docs/db/20-db-analysis.md#dimension-维度字典`、`docs/design/test.md#数据校验`。

## T02 后台多值草稿往返修复

- **目标**：后台草稿审核接受、标注工作台加载/回显与保存往返正确支持 multi enum 与 multi ref 多条观测，保留既有观测 ID 与证据所属，修复引用型多值保存报错。
- **改动范围**：`apps/admin/src/web/annotate/model.ts`、`apps/admin/src/web/components/annotate/DimensionPane.tsx`（如需）、`apps/admin/src/web/pages/AnnotatePage.tsx`（如需）、`apps/admin/src/web/annotate/model.test.ts`（新增）、`apps/admin/package.json`（测试文件清单）；不改导入校验与事实源 schema。
- **依赖**：T01
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿；新增往返用例覆盖 multi enum 与 multi ref（含 `openingTrigger`/`openingEvent`/`paradigmMembership`）从草稿接受到 `itemsFromBook`/`applyDraftToItems`/`buildBookFromItems` 后全部并列值保留、既有 observation id 与证据归属不丢失。
  2. 在引用型 multi 维度选择多个值后保存不再出现「已评估但缺少 ref id」；`pnpm typecheck`、`pnpm lint` 通过。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-admin.md#草稿审核`、`docs/design/40-skill.md#6-后台接入`、`docs/design/test.md#离线自测命令ci-check-job-同口径`。

## T03 后台 AI 评审草稿扫描、导入与删除清理

- **目标**：单书草稿审核页自动识别 AI 评审草稿并可手动只读扫描；只有「导入待审核」经现有导入校验入队；删除书目清理该书 AI 评审工作区。
- **改动范围**：`apps/admin/src/server/app.ts`、`apps/admin/src/server/book-delete.ts`、`apps/admin/src/web/components/annotate/DraftQueuePane.tsx`、`apps/admin/src/web/pages/DraftsPage.tsx`、`apps/admin/src/web/api.ts`、`apps/admin/src/server/app.test.ts`；不改事实源结构。
- **依赖**：T02
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿；`GET /api/novels/{id}/ai-review` 覆盖缺失（available=false）、可解析（available=true）、无法解析（unreadable=true）、id 非法（1001）且不泄露路径；`POST /api/novels/{id}/ai-review/import` 复用导入校验，成功入 pending 且不写事实源，书目/草稿缺失 1002、无法读取/解析/校验失败 1004、语料缺失/变化 1003。
  2. 草稿审核页进入自动检查，扫描按钮始终可见且只读，导入按钮才写队列；卡片与错误文案为业务语言且不含路径/程序术语；删除书目清理 `.data/ai-review/{id}/` 且不影响其他书目。
  3. `pnpm typecheck`、`pnpm lint` 通过。
- **回滚**：`git revert <sha>`；无数据迁移（仅新增只读/清理路径）。
- **参考**：`docs/design/40-skill.md#6-后台接入`、`docs/api/10-api-admin.md#get-novelsidai-review`、`docs/api/10-api-admin.md#post-novelsidai-reviewimport`、`docs/design/30-admin.md#草稿审核`。

## T04 AI 评审 Skill 本体与辅助脚本

- **目标**：`.agents/skills/webnovel-opening-review/` 可按契约完成单本盲评、证据定位、严格校验与确定性报告生成；离线自测可运行并接入 CI。
- **改动范围**：`.agents/skills/webnovel-opening-review/**`、根 `package.json`（新增 `skill:test`）、`tsconfig.json`（纳入 Skill 脚本 typecheck）、`.github/workflows/ci.yml`（check 增加 `pnpm skill:test`）；不改后台、事实源 schema 与既有数据。
- **依赖**：T01（可与 T02/T03 并行，改动范围无交集）
- **验收**：
  1. `pnpm skill:test`、`pnpm typecheck`、`pnpm lint` 全绿；离线自测覆盖 `brief` 资格预检/动态字典/`reviewGuide` 缺失报错/白名单投影不含 `synopsis`、`platformTags`、`importanceTier`、`includedReason`、`book.notes`、既有 `observations`/`evidences`；`locate` 唯一/零/多命中与累计坐标；`validate` 覆盖、按维度证据、`absent`/`na`、低置信、`createdAt`、同一引文重复挂载、引文预算公式、motif axis、`reviewGuide`；`report` 拒绝非法草稿、确定性输出且中文显示名正确；`producer` 读取 `SKILL.md` `metadata.version` 且 `draft:<producer>` ≤40 字符。
  2. 合成 fixture 走通 `validate → report`，报告不出现路径/内部字段名/SHA/规则版本；`SKILL.md` 与 `references/workflow.md` 不硬编码维度清单或固定数量，写明输入/读取/写入路径、盲评边界与人工交接。
  3. 重跑相同输入覆盖生成相同 `draft.json`/`report.md`，不写 `data/library/` 与 `.data/annotation-drafts/`。
- **回滚**：`git revert <sha>`；删除新增 Skill/脚本与根命令，无数据迁移。
- **参考**：`docs/design/40-skill.md#1-定位与边界`、`#2-触发输入与前置`、`#3-审阅流程`、`#4-输出契约`、`#5-辅助脚本与校验回路`、`#7-维度维护与派生`、`#8-验证口径`。

## T05 文档状态、命令入口与变更记录收尾

- **目标**：实现完成后同步文档状态、命令清单、仓库规则与变更记录，消除残留固定维度数量表述。
- **改动范围**：`docs/api/00-api-index.md`、`docs/design/30-admin.md`、`docs/design/test.md`、`docs/design/build.md`（如需）、`README.md`、`AGENTS.md`、`CHANGELOG.md`；不改代码与事实源结构。
- **依赖**：T01、T02、T03、T04
- **验收**：
  1. API 清单新增接口与设计文档状态改为已实现，页面状态括号内「待实现」标注移除；全仓 grep 不再有「x/18」「0–18」「十八个维度」「18 列」等失效固定数量表述（测试夹具/历史 CHANGELOG 除外）。
  2. README 与 AGENTS 自测清单含 `pnpm skill:test`；AGENTS 删除书目清理范围含 `.data/ai-review/{id}/`，并记录维度/评审指引单一事实源与动态维度数量；CHANGELOG `[Unreleased]` 补面向用户条目，无任务卡编号、不 bump 版本号。
  3. `pnpm data:check --ci`、`pnpm gate:md`、`pnpm lint` 通过。
- **回滚**：`git revert <sha>`；纯文档改动，无数据迁移。
- **参考**：`docs/design/40-skill.md`、`docs/design/test.md`、`docs/design/build.md`、`docs/design/30-admin.md`。

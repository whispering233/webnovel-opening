# 任务卡片

约定：一张卡片执行完并验证通过后立即删除；commit 首行为 `T0x <标题>`；`CHANGELOG.md` 不出现卡片编号。卡片格式与并行判定见仓库根 `AGENTS.md`。

## 卡片清单

### T10 后台双栏标注工作台与草稿队列

- **目标**：在后台实现双栏标注工作台：左侧只读本机 `NN.txt` 并支持选中定位，右侧 18 维度四态表单；保存/导入时按公式计算 `fromCumulativeChar`/`toCumulativeChar` 并校验；展示草稿审核队列，人工确认后才经 `PUT /books/{id}` 写事实源并记录 `annotator` 来源；拒绝/未确认草稿不入事实源。
- **改动范围**：`apps/admin/src/web/**`（标注路由、组件、草稿队列与路由注册）；不改服务端 API、schema、scripts 与静态站。
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck && pnpm --filter ./apps/admin build` 通过；无新增 LLM 调用或模型密钥配置。
  2. 用临时副本验证：选中文本得到正确文件偏移，累计坐标按公式与 `book_chapter.cumulativeCharCount` 计算；`absent/na` 时六位置字段清空；引文超限/偏移越界保存被拒；接受一条草稿并保存后，`data/library/books/{id}.json` 才新增对应 `observation`/`evidence` 且保留 `annotator`/来源，拒绝草稿不产生事实源 diff。
  3. 缺本机语料或冻结章节指纹不匹配时显示可执行提示且拒绝保存；不请求付费/锁定章节。
- **回滚**：`git revert <sha>`；删除 `.data/annotation-drafts/` 与本地临时副本，无事实源迁移。
- **参考**：`docs/design/30-admin.md`（标注工作台）、`docs/design/10-pipeline.md`（§11）、`docs/db/20-db-analysis.md`（observation/evidence）、`docs/api/10-api-admin.md`（草稿与 PUT /books）。

### T11 CI 自测接入与管线联调

- **目标**：把本批新增的离线自测（`data:download:test`、`data:annotate:test`、`web test`、`admin test` 等实际存在的脚本）与既有自测一起接入 `.github/workflows/ci.yml` 的 `check` job，并同步 `docs/design/build.md` / `test.md` 的命令口径，跑通全管线（不触发真实网络采集/浏览器）。
- **改动范围**：`.github/workflows/ci.yml`、`docs/design/build.md`（本地命令/CI 表）、`docs/design/test.md`（自测命令）；不改业务代码与根 `package.json` scripts。
- **依赖**：T10
- **验收**：
  1. CI `check` job 包含所有已实现的离线自测（现有 `data:check:test`、`data:split:test`、`data:collect:test`、`gate:test` 与新增 `data:download:test`、`data:annotate:test`、`web test`、`admin test` 等实际存在的脚本），不引用不存在或已延后的命令。
  2. 本地等价全量命令全绿：`pnpm typecheck && pnpm lint && pnpm data:check --ci` 加上述全部自测与 `gate:test`；不访问网络、不启动真实浏览器。
  3. `docs/design/build.md` 与 `test.md` 的命令/门禁描述与 CI 一致；门禁 7 与 `data:leak` 仍未写入 workflow。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/build.md`（CI、门禁清单）、`docs/design/test.md`（自测命令、不做）。

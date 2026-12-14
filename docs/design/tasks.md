# 任务卡片

约定：一张卡片执行完并验证通过后立即删除；commit 首行为 `T0x <标题>`；`CHANGELOG.md` 不出现卡片编号。卡片格式与并行判定见仓库根 `AGENTS.md`。

## 卡片清单

### T11 CI 自测接入与管线联调

- **目标**：把本批新增的离线自测（`data:download:test`、`data:annotate:test`、`web test`、`admin test` 等实际存在的脚本）与既有自测一起接入 `.github/workflows/ci.yml` 的 `check` job，并同步 `docs/design/build.md` / `test.md` 的命令口径，跑通全管线（不触发真实网络采集/浏览器）。
- **改动范围**：`.github/workflows/ci.yml`、`docs/design/build.md`（本地命令/CI 表）、`docs/design/test.md`（自测命令）；不改业务代码与根 `package.json` scripts。
- **依赖**：无
- **验收**：
  1. CI `check` job 包含所有已实现的离线自测（现有 `data:check:test`、`data:split:test`、`data:collect:test`、`gate:test` 与新增 `data:download:test`、`data:annotate:test`、`web test`、`admin test` 等实际存在的脚本），不引用不存在或已延后的命令。
  2. 本地等价全量命令全绿：`pnpm typecheck && pnpm lint && pnpm data:check --ci` 加上述全部自测与 `gate:test`；不访问网络、不启动真实浏览器。
  3. `docs/design/build.md` 与 `test.md` 的命令/门禁描述与 CI 一致；门禁 7 与 `data:leak` 仍未写入 workflow。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/build.md`（CI、门禁清单）、`docs/design/test.md`（自测命令、不做）。

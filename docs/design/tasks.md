# 任务卡片

本批次目标：**CI 上线与切章修复**。CI 侧含 `ci.yml`（`check` / `build` / `deploy` 三 job，含 Pages 部署）、`release.yml`、`astro` 的 `site`/`base` 与 Markdown 引用链接的 base 注入、`scripts/gate/` 三个门禁脚本与 `engines` 收紧；切章侧含目录块全篇识别、标题体长度口径、卷边界报告、区间外阈值与删除 `--force`。不含 DaoSearch 接入、下载器与后台界面。

约定：一张卡片执行完并验证通过后立即删除；commit 首行为 `T0x <标题>`；`CHANGELOG.md` 不出现卡片编号。卡片格式与并行判定见仓库根 `AGENTS.md`。清单在设计文档复核通过后创建。

## 卡片清单

并行判定：T01、T02、T04、T05 四张并行（改动范围无交集）；T03 依赖 T01 与 T02。

### T01 静态站子路径部署准备
- **目标**：`apps/web` 在 `base=/webnovel-opening/` 下的构建产物中，所有内部链接可达（含综述页 `{{book:}}` / `{{obs:}}` 跳转）
- **改动范围**：`apps/web/astro.config.mjs`、`apps/web/src/lib/urls.ts`、`apps/web/src/lib/remark-references/**`；不改 `packages/**`、`data/**`
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/web build` 退出码 0
  2. `grep -rn 'href="/books/' apps/web/src` 无命中（Markdown 引用链接不再写死根路径）
  3. 构建产物中不存在无前缀的站内绝对链接：`grep -REo 'href="/(books|matrix|review)/' apps/web/dist` 无命中
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#部署`

### T02 三道构建门禁与运行时约束
- **目标**：`pnpm gate:source`、`pnpm gate:dist`、`pnpm gate:md` 可执行，命中违规退出码 1、干净退出码 0；`engines.node` 收紧为 `>=22.18`
- **改动范围**：`scripts/gate/**`、根 `package.json`（scripts 与 engines）；不改 `.github/**`、`apps/**`
- **依赖**：无
- **验收**：
  1. `pnpm gate:source && pnpm gate:md` 退出码 0
  2. 在 `apps/web/src` 建一个含 `preprocess-novel` 字面量的文件后 `pnpm gate:source` 退出码 1；删除后恢复 0
  3. `pnpm --filter ./apps/web build` 后 `pnpm gate:dist` 退出码 0；向 `dist/index.html` 插入 `{{obs:probe}}` 后重跑退出码 1（随后重新构建）
  4. `node -p "require('./package.json').engines.node"` 输出 `>=22.18`
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#门禁清单`、`#实现归属`

### T03 CI workflow 与 Pages 部署
- **目标**：推送后 `check`、`build`、`deploy` 三个 job 在 Actions 上成功；`main` 合并后 Pages 站点可访问
- **改动范围**：`.github/workflows/ci.yml`
- **依赖**：T01、T02
- **验收**：
  1. `main` 推送后该 workflow 结论 success，三个 job 均出现
  2. `curl -sI https://whispering233.github.io/webnovel-opening/` 返回 200（前置：仓库 Pages Source 已设为 GitHub Actions）
  3. 门禁 1 有效：本地 `git add -f data/raw-novel/probe.txt` 后执行 workflow 内的 `git ls-files` 检查命令退出码 1，随后 `git rm --cached data/raw-novel/probe.txt` 并删除文件
- **回滚**：`git revert <sha>`；仓库设置里把 Pages Source 改回 Deploy from a branch
- **参考**：`docs/design/build.md#ci`、`#部署`

### T04 Release workflow
- **目标**：推送 `v*` tag 后自动创建与该版本 `CHANGELOG` 段一致的 Release；tag、`package.json.version`、`CHANGELOG` 三方不一致时 workflow 失败且不建 Release
- **改动范围**：`.github/workflows/release.yml`
- **依赖**：无
- **验收**：
  1. `grep -q 'package.json' .github/workflows/release.yml && grep -q 'CHANGELOG.md' .github/workflows/release.yml` 退出码 0（三方校验步骤存在）
  2. 在用户授权下推送一次性测试 tag `v0.0.1-verify`，workflow 结论 failure 且 Releases 页面无新增条目；随后删除本地与远端该 tag
- **回滚**：`git revert <sha>`；删除测试 tag
- **参考**：`docs/design/build.md#releaseyml`

### T05 切章修复
- **目标**：多卷合订本在报告中给出「疑似 N 卷」与卷边界行号；标题体 41–60 字的中英双语标题不再被整章并入上一章；判据失败不写样本、CLI 不再接受 `--force`
- **改动范围**：`scripts/split/**`；不改 `packages/schema/**`、`docs/**`
- **依赖**：无
- **验收**：
  1. `pnpm data:split:test` 全绿，且包含断言：目录块被排除（近空阈值取 `split.tocBodyMaxChars`）、标题体 41–60 被接受并标 `long-title`、`parseChineseNumber('廿三')===23`、`parseChineseNumber('卅五')===35`、卷标题与章号重置两类信号均能产生卷边界、「疑似 N 卷」等于边界数 + 1、`--force` 不再是合法参数
  2. 用判据失败的输入跑 `pnpm data:split`：退出码 1，且 `--out` 目录里上一轮的 `NN.txt` 未被删除
  3. 若原文在手：从姑获鸟 30 章逐章 sha256 全等；龙族报告出现「疑似 N 卷」与卷边界行号（原文不在则如实记录缺口）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/10-pipeline.md#4-标题候选竞争`、`#6-判据`、`#10-命令`、`#11-语料准备要求`


# 任务卡片

本批次目标：**CI 上线与切章修复**。CI 侧含 `ci.yml`（`check` / `build` / `deploy` 三 job，含 Pages 部署）、`release.yml`、`astro` 的 `site`/`base` 与 Markdown 引用链接的 base 注入、`scripts/gate/` 三个门禁脚本与 `engines` 收紧；切章侧含目录块全篇识别、标题体长度口径、卷边界报告、区间外阈值与删除 `--force`。不含 DaoSearch 接入、下载器与后台界面。

约定：一张卡片执行完并验证通过后立即删除；commit 首行为 `T0x <标题>`；`CHANGELOG.md` 不出现卡片编号。卡片格式与并行判定见仓库根 `AGENTS.md`。清单在设计文档复核通过后创建。

## 卡片清单

### T03 CI workflow 与 Pages 部署
- **目标**：推送后 `check`、`build`、`deploy` 三个 job 在 Actions 上成功；`main` 合并后 Pages 站点可访问
- **改动范围**：`.github/workflows/ci.yml`
- **依赖**：无（T01 的 base 注入与 T02 的门禁脚本已在 `main` 上）
- **验收**：
  1. `main` 推送后该 workflow 结论 success，三个 job 均出现
  2. `curl -sI https://whispering233.github.io/webnovel-opening/` 返回 200（前置：仓库 Pages Source 已设为 GitHub Actions）
  3. 门禁 1 有效：本地 `git add -f data/raw-novel/probe.txt` 后执行 workflow 内的 `git ls-files` 检查命令退出码 1，随后 `git rm --cached data/raw-novel/probe.txt` 并删除文件
- **回滚**：`git revert <sha>`；仓库设置里把 Pages Source 改回 Deploy from a branch
- **参考**：`docs/design/build.md#ci`、`#部署`

# 任务卡片

本批次完成线：**能读到静态成品** —— 真实切章产物进事实源，静态站能构建出矩阵、详情页与综述页。不含后台界面、采集命令、CI 发布，它们属于下一批次。

执行约定：一张卡片执行完并验证通过后立即删除；`CHANGELOG.md` 不出现卡片编号。

## 卡片清单

### T04 books 命令

- **目标**：`pnpm data:books --from-rank <书名> --slug <slug>` 从已采快照生成作者与书目草稿，结果通过 `data:check`
- **改动范围**：`scripts/collect/books.ts`、`package.json`；不碰 `apps/`
- **依赖**：无
- **验收**：
  1. 书名匹配 0 条或多条（不同 `platformBookId`）时报错退出，不写文件
  2. 目标 `books/<slug>.json` 已存在时报错，不覆盖
  3. 作者四条匹配规则各有用例：命中平台 id、命中同名回填、都不命中新建、同 id 不同名报错
  4. 生成结果通过 `pnpm data:check`
- **回滚**：`git revert <sha>`；删掉生成的两个文件即可
- **参考**：`docs/design/10-pipeline.md` §8.5

### T05 真跑一期并核对

- **目标**：事实源里有一期真实的起点月票榜 top100，且与页面一致
- **改动范围**：`data/library/ranks/**`；不改代码
- **依赖**：T03
- **验收**：
  1. `data/library/ranks/qidian-monthly-ticket-2026-11.json` 记录数为 100，`rank` 为 1–100 连续，`platformBookId` 无重复
  2. 第 1/60/100 名的书名与页面逐条核对一致
  3. `pnpm data:check` 通过；同一期重跑一次，`git status` 无变化
- **回滚**：删除该 JSON 文件
- **参考**：`docs/design/10-pipeline.md` §8.4

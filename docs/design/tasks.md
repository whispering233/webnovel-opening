# 任务卡片

本批次完成线：**能读到静态成品** —— 真实切章产物进事实源，静态站能构建出矩阵、详情页与综述页。不含后台界面、采集命令、CI 发布，它们属于下一批次。

执行约定：一张卡片执行完并验证通过后立即删除；`CHANGELOG.md` 不出现卡片编号。

## 卡片清单

### T01 rank_record 扩展与三条新校验

- **目标**：榜单记录能表示「未入库的书」，且 `data:check` 能报出跨平台错绑、应绑未绑、作者重名
- **改动范围**：`packages/schema/src/rank.ts`、`packages/schema/src/check.ts`、`packages/schema/src/library.ts`、`packages/schema/fixtures/**`；不改前端
- **依赖**：无
- **验收**：
  1. `rankRecordSchema` 含 `platformBookId`（必填）与 `platformTitle`（可空），`bookId` 可空；`pnpm typecheck` 通过
  2. 构造 5 个坏样本，`pnpm data:check` 分别报出：悬空 `bookId`、同 `(platformId, platformBookId)` 两条书、`rank_record` 绑到跨平台书、作者 `name` 重复、同平台作者 id 挂到两个 author
  3. `pnpm data:check:test` 全绿，新用例覆盖上述 5 类
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/db/10-db-library.md`（`rank_record`）、`docs/design/10-pipeline.md` §8.5

### T02 无头浏览器抓取与榜单解析

- **目标**：给定榜单 URL 能拿到渲染后 DOM；解析出记录；页面结构或期号对不上时明确失败，不产出半份数据
- **改动范围**：`scripts/collect/browser.ts`、`scripts/collect/qidian-rank.ts`、`scripts/collect/fixtures/**`、`scripts/collect/self-test.ts`；不写盘
- **依赖**：T01（记录结构）
- **验收**：
  1. `pnpm data:collect:test` 全绿且**不联网**，至少覆盖：正常页解析、第 1 页无 page 后缀的 URL、`-pageN/` 的 URL、标题年月不符、`data-rid` 断号、第 1 页 0 条、非首页 0 条视为结束、浏览器路径全不存在时报错
  2. fixture 为裁剪后的结构子集（保留 `li[data-rid]`、`data-bid`、`h2`、`p.author` 锚点），单文件 < 10 KB
  3. 抓取函数通过注入的 spawn 测试，测试进程不启动真实浏览器
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/10-pipeline.md` §8.1–§8.2

### T03 ranks 命令

- **目标**：`pnpm data:ranks --board <id> --period <月或区间>` 采一期写入 `data/library/ranks/`，收缩与历史改写被拒，重跑零 diff
- **改动范围**：`scripts/collect/config.ts`、`scripts/collect/ranks.ts`、`package.json`；不碰 `data/library/books`
- **依赖**：T02
- **验收**：
  1. 自测覆盖：区间展开含跨年、`2026-13` 与 `2026-6` 被拒、逆序区间被拒、`--top 501` 被拒、新集合是旧集合真子集时拒绝且需 `--force-shrink`、内容未变时零 diff、既有 `manual` 记录在重采后保留
  2. `--dry-run` 不发写盘调用（用注入的文件写入器断言未被调用）
  3. `package.json` 出现 `data:ranks` 与 `data:collect:test`
- **回滚**：`git revert <sha>`；产物目录可删
- **参考**：`docs/design/10-pipeline.md` §8.3–§8.4、`docs/design/config.md`（采集）

### T04 books 命令

- **目标**：`pnpm data:books --from-rank <书名> --slug <slug>` 从已采快照生成作者与书目草稿，结果通过 `data:check`
- **改动范围**：`scripts/collect/books.ts`、`package.json`；不碰 `apps/`
- **依赖**：T03（需要已采快照）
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

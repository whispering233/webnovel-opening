# 任务卡片

任务卡片只由主会话修改；规则见根目录 [`AGENTS.md`](../../AGENTS.md)。修改 `packages/schema` 的 commit 必须同时包含 `docs/db/` 对应改动。

### T01 暗色 token 与 AntD 双主题基础
- **目标**：在 `packages/ui/tokens.css` 增加 `html[data-theme='dark']` 暗色 token 覆盖（暖中性反转色板，含 `color-scheme`）；`theme.ts` 拆出 `createAdminTheme(mode)`（浅色映射保持不变，暗色使用 `theme.darkAlgorithm` + 暗色映射 + 反转 ink 主色/主按钮深色文字，保留 `cssVar.key: 'wn-admin'` 与 Button 阴影 none）；后台根节点接入主题状态（首帧同步读取偏好，非 effect）与 `apps/admin/index.html` `<head>` 内联防闪白脚本（`wn-admin-theme` 仅接受 `light`/`dark`，非法值/异常回退浅色）；静态站保持浅色不受影响。
- **改动范围**：`packages/ui/tokens.css`、`apps/admin/index.html`、`apps/admin/src/web/theme.ts`、`apps/admin/src/web/main.tsx`、`apps/admin/src/web/theme-mode.tsx`（新增，主题状态/上下文）、`apps/admin/src/web/styles/global.css`
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm lint`、`pnpm --filter ./apps/web build` 通过
  2. 浏览器验证：`localStorage` 预置 `wn-admin-theme=dark` 后刷新首屏即暗色且无白闪；所有后台页面与 Modal/Drawer/Select/DatePicker/Tooltip 跟随暗色；浅色模式下现有页面视觉零回归；非法值/存储异常回退浅色；`color-scheme` 随主题变化；静态站页面仍为浅色且无 `data-theme`
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[architecture.md](architecture.md#后台样式与-ant-design-css-variables)、[DESIGN.md](../ui/DESIGN.md#暗色主题仅后台)、[30-admin.md](30-admin.md#全局导航与单书工作区)

### T02 顶部主题切换按钮与偏好记忆
- **目标**：替换顶部导航右侧空白 spacer 为 40×40 动作式主题切换图标按钮（浅色显示 `MoonOutlined`，暗色显示 `SunOutlined`；`aria-label`/`title` 为「切换到暗色模式」/「切换到浅色模式」；不设 `aria-pressed`）；点击切换浅/暗并写入 `localStorage` 键 `wn-admin-theme`，刷新后保持；导航保持居中；按钮点击区与样式符合工具变体 token。
- **改动范围**：`apps/admin/src/web/App.tsx`、`apps/admin/src/web/components/ThemeToggle.tsx`（新增）、`apps/admin/src/web/styles/global.css`
- **依赖**：T01
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm lint` 通过
  2. 浏览器验证：默认浅色显示月亮图标与「切换到暗色模式」；点击后切换暗色、图标变太阳、标签变「切换到浅色模式」、`localStorage` 值为 `dark`；再点击恢复浅色与 `light`；刷新保持上次选择；按钮 40×40 靠右且导航居中；无控制台错误；静态站不受影响
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[30-admin.md](30-admin.md#全局导航与单书工作区)、[DESIGN.md](../ui/DESIGN.md#暗色主题仅后台)

### T03 全量验证与收尾
- **目标**：确认暗色模式测试、构建、门禁与手工验收通过，设计文档与实现一致，任务卡片清空。
- **改动范围**：无代码改动；仅在验证发现不一致时修正相关设计文档状态描述
- **依赖**：T01、T02
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci`、`pnpm gate:source`、`pnpm gate:md`、`pnpm gate:dist` 全绿
  2. 按 [`test.md`](test.md#手工验收清单) 第 8 项完成后台暗色模式检查（含刷新无闪白、localStorage 持久化/非法值回退、全部弹层与新窗口静态站浅色验证），确认 `docs/design/tasks.md` 清空
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[test.md](test.md#手工验收清单)、[DESIGN.md](../ui/DESIGN.md#暗色主题仅后台)

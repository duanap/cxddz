# 开发指南

D08–D10 已完成离线对局、基础 AI、标准 AI 和回放。下一阶段为 D11，联机服务和网页客户端尚未实现。

## 安装与验收

```sh
pnpm install --frozen-lockfile
pnpm run check
```

在 Debian GNU/Linux 13 上使用 Node.js 24.24.0、pnpm 11.25.0、TypeScript 5.9.3、Vitest 4.0.18 和 fast-check 4.3.0 验证。检查依次执行类型检查、Node.js 样例与 Vitest。首批无需环境变量或数据库。

另在临时目录验证 Vite 7.3.8 最小页面构建和 better-sqlite3 12.6.2 内存查询（SQLite 3.51.2）。未接入应用运行环境，部署前仍需验证目标平台。

## D08–D10 对局与模拟

创建 `packages/game` 的 `Game`，指定 n、seed，可选 last 和 base。调用 `seat()` 获取当前操作人的视图。向 `packages/ai` 的 `decide` 传入视图与是否启用标准策略，再按视图中的 id 和 version 调用 `act`。准备按座位依次确认。检查 result 后使用 `next` 新开一局，上局庄家先叫。

`save()` 保存裁判记录。使用 `packages/replay` 的 `replay` 重建对局，并比较 events 和 result。事件中 played 为实际打出的牌，score 和 penalty 分别记录实收分和罚分。

```sh
node packages/replay/benchmark.ts 5000 cxddz.jsonl
```

第一个参数为每种人数的目标局数，向上补齐整轮。第二个参数为新文件路径，已有文件不会覆盖。失败时保留已提交动作与出错操作。存档包含种子及私有动作，禁止用作玩家视图、AI 输入或普通日志。详见[测试报告](testing.md)。

## 离线调用顺序

- `packages/cards` 用 0–51 标识实体牌。向 `deal` 注入 `seeded` 可复现发牌。
- `packages/rules` 的 `auction`、`bid`、`declare`、`choose`、`bury` 推进开局。对外仅使用对应座位的 `view`。
- 先用 `adjudicate` 处理首家出牌。若已结束，直接结算。否则按返回的实际牌组执行 `lead`、`follow` 和 `winner`。
- `collect` 累计墩分，`outcome` 返回阶段或结果。调用方须保存挑战决定，拉闸时向 `settle` 传入底牌。

## 开发前

1. 阅读 README.md、AGENTS.md、CONTRIBUTING.md。
2. 阅读 [楚雄大地主规则](game-rules/大地主.md)，区分已确认与待核实条目。
3. 检查当前分支、工作区和最近提交。
4. 确认任务不越过本仓库玩法边界。

## 开发约定

- 文档和用户可见说明使用中文。
- 保持变更聚焦，避免无关重构。
- 规则先行：规则确认、状态设计、实现、测试、文档同步。
- 不在缺少架构决策时引入框架、数据库或第三方服务。

## 工程初始化与交付顺序

1. D01 核对 Node.js LTS、pnpm、TypeScript、Vite 与 SQLite 驱动的兼容性，记录操作系统和精确版本。本仓库独立维护依赖锁、环境变量示例和 CNB 配置。
2. 先在干净环境验证安装、类型检查和测试，再将实际可用的命令写入本页。保留现有样例，逐步增加直接调用正式规则模块的测试。
3. 第二批通过后，按阶段接入联机和客户端。架构变化需记录决策、替代方案和影响。
4. 以 main 为主线，独立记录中文提交和未发布变更。每阶段附验收命令、环境、结果与未完成事项。发现真实牌局问题时保留脱敏牌例，修正后加入回归集。

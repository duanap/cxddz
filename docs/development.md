# 开发指南

D15 综合验收与 D16 隔离部署、回滚演练已在本地执行，未正式发布或上线。

[第四批分片模拟、压测及隔离切换命令](acceptance/D15-D16.md)

## 安装与验收

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run build
pnpm start
```

在 Debian GNU/Linux 13 上使用 Node.js 24.24.0、pnpm 11.25.0、TypeScript 5.9.3、Vitest 4.0.18 和 fast-check 4.3.0 验证。检查依次执行类型检查、Node.js 样例与 Vitest。首批无需环境变量或数据库。

## D11–D14 运行方式

服务在 127.0.0.1:3811 同源提供构建后的网页、POST /enter、GET /records 和 /table/房号 WebSocket。会话由 HttpOnly Cookie 绑定。使用独立浏览器配置文件模拟多位玩家。同一会话在同一房间新开标签会接管原座位。

环境变量见 [.env.example](../.env.example)，直接由进程传入。默认每次操作 30 秒，超时进入托管，AI 间隔 650 毫秒。暂停保留剩余毫秒，断线期间正常计时。底分输入范围 1–100，最近战绩展示 30 局。这些是当前应用默认值。数据库默认写入 runtime/cxddz.sqlite，须使用可写目录，禁止提交运行数据。

先执行构建。可用 `pnpm exec playwright install chromium` 安装浏览器，也可通过 CHROME 指定现有 Chromium。执行 `pnpm run browser` 自动启动隔离服务，使用 43811 端口和临时数据库。无须预先启动开发服务。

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
3. 后续按 D15–D16 执行综合验收、隔离部署和回滚演练。架构变化需记录决策、替代方案和影响。
4. 以 main 为主线，独立记录中文提交和未发布变更。每阶段附验收命令、环境、结果与未完成事项。发现真实牌局问题时保留脱敏牌例，修正后加入回归集。

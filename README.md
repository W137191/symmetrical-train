# 俄罗斯方块 · 指标作业

> 架空计划经济工业背景的单人方块游戏。方块 = 生产物料，消行 = 完成指标，堆顶 = 事故，Game Over = 因公殉职。
> 基调冷、克制、公文语气。不出现真实国名、地名、年份、人名或历史事件。

## 当前状态

**P0 / P1 / P2 已验收，P3 已完成待验收。** P0 实现三项精确算法；P1 实现完整操作与预览；P2 实现三关循环与结算；P3 实现消行划线动画。

## 快速开始

环境：Node.js 18+（推荐 20+），npm。

```bash
npm install
npm run dev        # 开发服务器
npm test           # 运行 P0 / P1 / P2 / P3 验收测试
npm run build      # 类型检查 + 生产构建
```

浏览器打开 Vite 输出的地址即可游玩。快捷键见游戏内面板。

## 核心功能

### P0 已实现

- 10 × 20 棋盘，7 种方块，四态旋转矩阵。
- 7-bag 随机：每袋七种各一次；`mulberry32` 种子随机源，测试可复现。
- SRS 旋转：I 与 JLSTZ 两套 wall kick 表，非中心旋转。
- 消行：扫描全盘 → 从下往上删满行 → 顶部补空行 → 重新扫描，带 20 次防死循环守卫。
- 下落与锁定：60Hz 固定时间步长；软降 40ms；锁定延迟 500ms，最多 15 次重置。
- 硬降立即锁定，不接受二次移动；顶出进入 `dead` 状态。

### P1 已实现

- DAS / ARR：左右键按住 170ms 后以 50ms 间隔连续平移，纯逻辑状态机集中在 `core/input.ts`。
- Hold 暂存：每块限一次，锁定下一块时重置；首次存入、再次交换。
- Ghost 落点：1px 虚线框（dash 4 / gap 4），不填色。
- Next 预览 3 格、Hold 预览 1 格。
- 备选键位：Z 逆转（Ctrl 备选）、C 暂存（Shift 备选）；Esc 暂停。

### P2 已实现

- 三关指标 10 / 18 / 30；达标进入结算，指标清零、棋盘重置、层级递增，不结转溢出行数。
- 结算界面：班次、完成指标、文书正文、继续按钮；末班显示结束画面（不循环）。
- 殉职：顶出进入 dead，显示殉职文案与重开按钮，回到第 1 班。
- 文书与殉职文案集中在 `src/content/`，公文语气；自动化测试断言无真实国名/地名/年份/人名、无感叹号，第 3 班文书 ≤ 15 字。

### P3 已实现

- 消行改为两阶段：锁定检测满行 → 进入 `clearing` 状态播划线动画 → 动画结束真正消行并结算。
- 红色 2px 横线从左扫到右 120ms，停留 60ms，无粒子无残影；多行从上到下依次启动，每行延迟 30ms。
- 动画时长作为表现 token 集中在 `src/render/palette.ts`；状态字段 `clearingRows` / `clearTimer` 在 `GameState`。
- `render/fx.ts` 提供纯函数 `strikeFraction` 与渲染函数，动画时序有独立测试。

## 配置说明

玩法数值集中在 `src/config.ts`：棋盘尺寸、时序、DAS/ARR、Next 长度、三关指标与下落间隔、方块类型表。
表现 token 集中在 `src/render/palette.ts`：背景、网格线、七种方块配色、Ghost、划线红。

关卡表：

| 班次 | 指标（行） | 下落间隔（ms） | 文书长度（字） |
| --- | --- | --- | --- |
| 1 | 10 | 800 | 80 |
| 2 | 18 | 600 | 40 |
| 3 | 30 | 400 | 15 |

## 目录结构

```
src/
├── config.ts              全部玩法数值常量
├── core/                  纯逻辑，无 DOM 依赖
│   ├── types.ts           类型定义
│   ├── rng.ts             7-bag 随机与 mulberry32
│   ├── board.ts           棋盘操作与碰撞
│   ├── piece.ts           方块定义、四态旋转、SRS kick 表
│   ├── gravity.ts         下落间隔、可下移判定、Ghost 落点
│   ├── lines.ts           满行判定与消行
│   ├── input.ts           DAS/ARR 状态机
│   └── game.ts            状态机、换关、重开
├── content/
│   ├── documents.ts       三班文书
│   └── epitaphs.ts        殉职文案
├── render/
│   ├── canvas.ts          主渲染与预览绘制
│   ├── fx.ts              消行划线动画
│   └── palette.ts         配色与动画时长
├── ui/
│   ├── hud.ts             指标、Next、Hold 面板
│   └── result.ts          结算、殉职、结束面板
└── main.ts                入口、固定步长循环、输入绑定
tests/                     vitest 验收测试（rng / lines / piece / game / input / hold / levels / content / clearing）
scripts/run-tests.mjs      测试启动器（规避 Windows 系统临时目录权限问题）
```

## 验收清单

- [x] 连续消行：两行同时满均被消除，上方行下移，顶部补空行（构造测试棋盘验证）
- [x] 抽 700 个方块，每种恰好 100 次，每 7 个内无重复
- [x] 硬降后立即锁定，无二次移动
- [x] 贴墙旋转按 SRS 踢墙，不穿墙
- [x] 顶出时进入 dead 状态
- [x] Hold 每块限一次，锁定后重置（`tests/hold.test.ts`）
- [x] DAS 170ms / ARR 50ms 时序（`tests/input.test.ts`）
- [x] 第 3 班文书字数 ≤ 15（`tests/content.test.ts`）
- [x] 全文案无真实国名、年份、人名、感叹号（`tests/content.test.ts`）
- [x] 三关全部可通、末班不循环（`tests/levels.test.ts`）
- [x] 顶出显示殉职文案并可重开（`tests/levels.test.ts`、`src/ui/result.ts`）
- [x] 划线动画 120ms 扫过 / 60ms 停留 / 30ms 错开（`tests/clearing.test.ts`）

## 贡献与许可证

- 贡献流程：**待补充**（暂无 `CONTRIBUTING.md`）。
- 许可证：**待补充**（暂无 `LICENSE`）。
- 旧版单文件游戏快照见 Git 标签 `legacy/quantum-void-v2.2`。

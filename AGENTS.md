# AGENTS.md — AI 编码助手协作约定

> 本文件面向 AI 编码助手。优先级：本文件 > README.md > 代码注释。
> 修改前先读本文件与 `src/config.ts`，不要凭印象虚构功能或命令。

## 1. 项目事实基线

- 项目：俄罗斯方块 · 指标作业。TypeScript + Vite + Canvas 2D，不使用游戏引擎。
- 架空计划经济工业背景。方块 = 生产物料，消行 = 完成指标，堆顶 = 事故，Game Over = 因公殉职。
- 逻辑与渲染分离：`src/core/` 纯逻辑无 DOM 依赖；`src/render/` 只读状态。
- 固定时间步长更新（60Hz），渲染用 `requestAnimationFrame`。
- 玩法数值集中在 `src/config.ts`；表现 token 集中在 `src/render/palette.ts`；禁止硬编码魔法数字。
- 无外部 CDN、外部字体、外部图标库。文案与注释用简体中文。
- 旧版单文件游戏在 Git 标签 `legacy/quantum-void-v2.2`，已删除出工作树。

## 2. 硬约束（违反即返工）

- 不得出现任何真实国名、地名、年份、人名、历史事件。
- 不得出现政治符号、旗帜、领袖形象。
- 不得解释「文书为什么越来越短」，不得在任何文本中点明隐喻。
- 所有文案用短句、名词化、公文语气，禁止感叹号。

## 3. 代码风格

- TypeScript strict 模式；2 空格缩进、分号结尾、单引号、`const` 优先。
- 类型定义在 `core/types.ts`；`GameState` 字段与规格一致，运行时计时器放在 `Game` 包装里。
- 函数用 camelCase，纯函数优先；core 不 import DOM相关模块。
- 注释用简体中文，说明「为什么」而非「做了什么」。

## 4. 测试与构建要求

- 测试框架：vitest，测试文件放 `tests/`；入口是 `scripts/run-tests.mjs`，因 Windows 系统 TEMP 目录有权限问题，不要在 script 里直接改成 `vitest run`。
- 每阶段改动后必须跑 `npm test` 与 `npm run build`，两者都通过才算完成。
- 新增玩法数值必须同步更新 `src/config.ts` 与相关测试。
- P0 验收清单见 README；P0 未通过验收不得开始 P1。
- 每阶段结束等用户确认再继续，不得擅自跨阶段实现。

## 5. 已确认的规格决议（16 条）

1. 换关：cleared 清零、不结转、棋盘重置、level+1。
2. 通关：第 3 班达标显示结束画面，不循环。
3. 连锁验收：改为「两行同时满 → 都消除、上方下移 2 格、顶部补 2 空行」。
4. Next 长度 3。
5. 固定时间步长 16.67ms（60Hz）+ accumulator 上限。
6. 玩法数值进 config.ts，配色/动画时长进 palette.ts。
7. 测试框架 vitest。
8. 清行动画状态字段已在 P3 加入（clearingRows / clearTimer），core 状态已重构为两阶段。
9. SRS：P0 写纯函数（四态 + 双 kick 表），P1 接输入。
10. 殉职后：显示文案 + 统计 + 重开按钮。
11. Z/C 为主按键，Ctrl/Shift 保留作备选并标注。
12. 随机数：mulberry32 种子 RNG，测试可复现。
13. 第 3 班文书：「指标三十行。无文书。」（10 字）。
14. 文案检查：加自动化测试断言禁词/感叹号/字数。
15. 项目标识去掉 roguelike 字样。
16. Git 身份：提交时显式用 `Hy4 <hy4@workbuddy.ai>`（本地配置是 Hy3，勿直接沿用）。

## 6. 目录职责

| 路径 | 职责 |
| --- | --- |
| `src/config.ts` | 全部玩法数值常量 |
| `src/core/` | 纯逻辑：类型、随机、棋盘、方块、下落、消行、DAS/ARR、状态机 |
| `src/ai/` | AI 训练与放权：特征、落点、模拟、进化、训练调度、观赏驱动 |
| `src/runtime.ts` | AI 可修改的运行时配置，核心逻辑从这里读取关卡/时序/规则 |
| `src/render/` | 渲染、配色、消行划线动画，只读状态 |
| `src/ui/` | HUD、结算/殉职/结束界面、AI 实验室面板 |
| `src/content/` | 三班文书与殉职文案 |
| `src/main.ts` | 入口、固定步长循环、输入绑定、训练调度 |
| `tests/` | vitest 验收测试 |

## 7. 修改约束

- 不修改 SRS kick 表与 7-bag 算法，除非用户明确要求。
- `resolveLines` 必须重新扫描全盘，不允许只处理一次。
- 消行两阶段：锁定检测满行进 `clearing`，动画结束才调用 `resolveLines`；不要在锁定时直接消行。
- 动画时长是表现 token，放 `render/palette.ts`；core 通过 import 使用，不硬编码。
- 硬降后立即锁定，不得二次移动。
- 顶出必须进入 `dead` 状态。
- 文案禁止出现隐喻解释与真实历史影射。
- 提交信息用简体中文，说明变更内容与验证结果。

## 7.1 证据与文档约束

- 本仓库维护：`decisions.md`（关键决策）、`HANDOFF.md`（交接清单）、`checks.md`（运行与试用记录）、`retrospective.md`（作者本人复盘）、`.evidence/`（5 阶段人机协同证据链）。
- `.evidence/` 下每次变更按 `01-intent` 到 `05-final-verdict` 五个文件归档；**事后补录必须标注「事后补录」**，未做的环节如实写「未进行」，禁止伪造人工审查或人工签字记录。
- `retrospective.md` 必须由作者本人撰写，AI 只能搭提纲，不得代写正文。
- 作者本人的提交应使用其本人 Git 身份；只有 AI 自己动手的提交才署 `Hy4 <hy4@workbuddy.ai>`。

## 8. AI 实验室约定

- `src/ai/` 纯逻辑，无 DOM 依赖；导入 core 的纯函数，不反向依赖 main 或 ui。
- 核心逻辑读 `runtime.ts` 的关卡表、时序、规则开关，不直接 import `config.ts` 的对应常量；新增可修改数值时同步扩展 runtime 与其默认值。
- AI 放权只改内存里的 runtime 对象，禁止 eval 或运行时写源码文件；「写代码」层只产出可复制文本。
- 训练必须可复现：对局用固定种子，跨代比较同一方块序列；精英权重跨代保留。
- 观赏模式的 moveTo 是持续动作，到位才出队；硬降后清空动作队列，下一块重新规划。
- 新增 AI 行为必须有测试覆盖，特别是可复现性、精英保留与真实接口下的消行。

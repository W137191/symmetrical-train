# HANDOFF — 工程交接清单

> 交接对象：下一位接手者（作者本人、同学或后续 AI）。目标：不看聊天记录也能运行、验证并继续改进本项目。
> 项目：俄罗斯方块 · 指标作业（分支 `tetris`，路径 `D:/1/俄罗斯方块`）。

## 1. 环境基准与一键验证脚本

- 运行环境：Node.js 18+（开发实测 20+ 亦可）、npm；Windows（Git Bash / PowerShell）与 macOS/Linux 通用。
- 技术栈：TypeScript 5.9（strict）、Vite 5.4、Vitest 2.1、Canvas 2D。无外部 CDN、无游戏引擎。
- 安装与启动：

  ```bash
  npm install
  npm run dev        # 本地开发服务器，默认 http://localhost:5173
  ```

- **一键验证**：`bash verify.sh`（Windows 下用 Git Bash 运行）。脚本内容即执行 `npm test` 与 `npm run build`；若 `node_modules` 不存在会先 `npm install`。
- 验收基准（本清单编写时实测）：
  - `npm test`：10 个测试文件、**54 项测试全部通过**（用时约 5s）。
  - `npm run build`：先 `tsc --noEmit` 通过，再 Vite 构建成功，输出到 `dist/`。
- Windows 注意：测试入口是 `scripts/run-tests.mjs`，会把临时目录指向项目内 `.tmp/` 以规避系统 TEMP 的 EPERM 问题。不要把它改回直接 `vitest run`。

## 2. 输入 / 数据当前接入状态

本项目为纯前端单机游戏，**无硬件、无传感器、无外部数据接口**。

- 输入来源：键盘事件（`← → ↓ ↑ / X / Z / Ctrl / Space / C / Shift / Esc`）驱动 `src/main.ts`；AI 观赏模式下由 `src/ai/watch.ts` 直接调用游戏接口。
- 随机源：`src/core/rng.ts` 的 `mulberry32` 种子伪随机 + 7-bag；主程序种子取 `Date.now()`，训练与测试使用固定种子。
- 配置文件与模式标注：
  - 正式玩法默认配置在 `src/config.ts`，未开启 AI 实验室时行为与原规格一致（非降级、非模拟替代）。
  - AI 训练使用**模拟对局（离线回放式评估）**，在固定种子下快速模拟整局，**不是**在真实界面里实时对局；观赏模式才是实时驱动真实游戏状态机。两者边界已在 `src/ai/simulate.ts` 与 `src/ai/watch.ts` 区分。
  - AI 放权写入 `src/runtime.ts`（内存对象），页面刷新即失效，不写入源码文件。
- 密钥与敏感信息：无；不接入任何外部 API。

## 3. 技术债务与已知边界局限

- **个人贡献证据缺失**：现有功能提交均署名 `Hy4`（AI），作者本人无署名提交；也无 `git diff` 逐行人工审查记录。需作者本人后续用真实提交补足（见第 4 节）。
- **无 MR/PR 评审记录**：远程仓库 `symmetrical-train` 的 `tetris` 分支通过直接 push 更新，PR 数为 0；所有功能阶段未走 Pull Request 评审。
- **仓库混装**：远程 `symmetrical-train` 含 15 个互不相关分支（默认分支为 `资源`），本项目仅占 `tetris` 分支，作为「单一项目仓库」提交课程作业时形态不理想。
- **清行动画与核心耦合**：动画时长 token 放在 `src/render/palette.ts`，而 `src/core/game.ts` 的 `clearingDuration` 直接 import 了这些表现常量（见 `core/game.ts` 顶部 import）。这使纯逻辑 core 依赖了 render 目录的常量，与「core 无渲染依赖」的初衷有张力。
- **AI 实验室局限**：
  - 进化策略只在固定种子、固定 60 块预算下优化权重，泛化到随机长局的表现未做系统验证。
  - 观赏模式的动作规划基于落点启发式（`src/ai/agent.ts`），未模拟 wall kick 路径，极端贴墙位置可能到不了理论落点。
  - 训练在主线程分代执行，单代约百毫秒级，训练期间主界面帧率会下降。
- **许可证刚补**：`LICENSE`（MIT）本次补齐；版权持有人按课程仓库名填为 `ZhangJunming`，如署名需调整请自行修改。

## 4. 优先承接任务（接续 Backlog）

1. **作者本人实名提交与复盘（最高优先，课程证据硬缺口）**：
   - 用作者本人 Git 身份做若干次真实、原子提交（例如完成第 2 条的小改进），在提交说明里写清意图与验证结果。
   - 按 `.evidence/README.md` 的模板为后续每次变更实时归档 5 阶段证据（不要事后补）。
   - 撰写 `retrospective.md`（AI 协同工程复盘）：人机分工事实、一次关键决策、一次 AI 出错与修正的经过、改进方向。
2. **建立独立仓库与 PR 流程**：将 `tetris` 分支独立为一个干净仓库并设为 `main`；后续改动走分支 + Pull Request，保留评审记录，不再直接 push 到主分支。
3. **消除 core 对 render 常量的依赖**：把划线动画时长常量移到 `src/config.ts`（或独立常量模块），让 `core/` 不再 import `render/`。
4. **同伴试用反馈记录**：请同学按 README 运行并记录试用意见到 `checks.md`（含复现步骤与结果）。

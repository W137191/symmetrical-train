# 04 Git Diff & Test — 真实运行结果（事后补录）

> 以下测试与构建结果于 **2026-12-23 12:51** 在本机对当前 `tetris` 分支代码真实运行取得（与提交 9a56e30 内容一致）。

## 变更规模（`git show --stat 9a56e30`）

- 提交号：`9a56e3040a8a065c2b48f55eecccb089329cc9d8`
- 提交信息：`feat: AI 实验室 —— 自我训练与逐级放权`
- 提交人：Hy4 <hy4@workbuddy.ai>（2026-12-22 20:51:59 +0800）
- 统计：`20 files changed, 1203 insertions(+), 36 deletions(-)`

## 测试结果（`npm test` 实测）

```
Test Files  10 passed (10)
     Tests  54 passed (54)
  Start at  12:51:05
  Duration  5.08s
```

## 构建结果（`npm run build` 实测）

```
> tsc --noEmit && vite build
✓ 27 modules transformed.
dist/index.html                   5.46 kB
dist/assets/index-Bwqzea92.js    22.15 kB
✓ built in 689ms
```

## 差异审查情况（如实说明）

- 测试断言、验证脚本与代码均由 AI 编写；测试中确实包含会失败的验证（例如初次接入时 P2 旧测试因消行改为两阶段而失败，随后按新规格适配测试预期）。
- 开发过程中 AI 自查并修复了两处观赏模式真实缺陷（动作重复规划导致抖动、moveTo 被提前出队导致只移动一格）。
- **未见人类逐行 `git diff` 审查的记录**。本文件中的 diff 仅列规模统计，未附逐行审阅结论。

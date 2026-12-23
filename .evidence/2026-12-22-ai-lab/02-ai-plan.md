# 02 AI Plan — 事后补录（来源：代码与提交结构）

> 补录日期：2026-12-23。以下为当时实现所依据的方案结构，由代码反推确认。

## 方案拆解

1. **落点评估核心**：六维特征（消行、空洞、聚合高度、凹凸度、最大高度、井深）与权重向量点积评分；枚举旋转态 × 横坐标求最优落点。
2. **进化训练**：12 个个体、30 代，固定种子评估公平性；精英保留 + 锦标赛选择 + 交叉 + 高斯变异。先用一次性探针测试验证曲线收敛（最佳消行 26→31 行），验证后删除该临时探针。
3. **四层放权**：通过新增 `src/runtime.ts` 内存运行时配置承载数值、关卡与规则开关；「写代码」层只产出可复制的 `config.ts` 文本。
4. **观赏模式**：AI 通过真实游戏接口（旋转/平移/硬降）驱动当前方块，抽出 `src/ai/watch.ts` 纯逻辑以便单测。
5. **测试设计**：为特征计算、落点搜索、可复现性、精英保留、四层产出与观赏驱动消行补 `tests/ai.test.ts`（15 项）。

## 受影响文件范围（来自提交 9a56e30 的真实统计）

20 个文件变更，新增 1203 行、删除 36 行。其中新增文件：
`src/ai/{agent,features,lab,simulate,trainer,watch}.ts`、`src/runtime.ts`、`src/ui/lab.ts`、`tests/ai.test.ts`、`CHANGELOG.md`（首次建立）。
修改文件：`index.html`、`src/config.ts`、`src/core/{board,game,gravity,types}.ts`、`src/main.ts`、`src/ui/hud.ts`、`README.md`、`AGENTS.md`。

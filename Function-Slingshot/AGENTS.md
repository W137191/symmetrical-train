# AGENTS.md · AI 协作约定

> 优先级：本文件 > README.md > CHANGELOG.md > 代码。
> 修改本文件前需告知用户。

## 项目身份

- 项目名：**Function Slingshot / 函数弹弓**，位于 `D:/1/愤怒的鸡鸡/Function-Slingshot/`。
- 定位：纯静态 Web 原型，MVP v0.1，2D 弹射破坏 + 弹道参数解谜。
- 与同目录其它项目（`--main`、`完美`）互不共享代码与设定；本项目是独立实现。

## 技术红线（不可违反）

1. 纯静态 HTML + CSS + 原生 JavaScript（ES2020+）。**禁止**构建工具、前端框架、TypeScript 编译产物、外部 CDN、外部字体、外部图标库。
2. 脚本必须用普通 `<script src>` 顺序加载，**不得**改成 ES Module（`type="module"` 在 `file://` 下会被浏览器 CORS 拦截，破坏"双击即运行"）。
3. 所有代码注释、UI 文案、文档一律使用简体中文。
4. 图标一律内联 SVG；画面一律 Canvas 程序化绘制；音效用 Web Audio 合成。不得引入任何官方游戏美术、角色名、关卡或音频。
5. 零外部资源依赖：`index.html` 必须能在 `file://` 下独立打开，所有相对引用同目录存在。
6. 设计令牌集中在 `css/app.css` 的 `:root`。
7. 坐标约定：世界 `x` 向右、`y` 向上；渲染时 `screenY = WORLD.height - worldY`。所有新增绘制代码都要遵守，画文字需用 `Renderer.text()` 切回屏幕坐标系。

## 游戏设计约束

- 重力 `g = 980` 固定，**不开放给玩家修改**。
- 函数卡只有一张：`Δy = a · x²`，`x = dx / WORLD.trajectoryUnit`；滑块只有 `a` 与蓝鸟分裂时间 `t`。
- 发射后不允许调参、不允许暂停；飞行中唯一操作是点击画面触发技能。
- 不做：鸟×鸟杂交、融合槽、杂交猪、配方表、图鉴 / 基因系统、角色升级、联网、关卡编辑器、教师模式 / 公式编辑器。
- 三种基础鸟（红 / 蓝 / 黑）行为固定；一种特殊猪（弹簧猪）。
- 预测线与实际飞行必须共用 `js/physics.js` 的 `trajectoryAt()`，不得各自实现一套弹道公式。

## 改动规范

- 任何改动都要在 `CHANGELOG.md` 追加一条记录。
- 新增关卡改 `js/config.js` 的 `LEVELS`；`blocks` 为 `[左下x, 左下y, 宽, 高, 材质]`，`pigs` 为 `{x, y, r, type}`（y 为圆心）。
- 改完必须验证：5 个 JS 文件语法、所有相对引用存在、页面 0 个 JS 异常 / 0 个资源加载失败、预测线与实飞逐帧偏差接近 0、**三个关卡按真实队列顺序仍存在清空全部猪的解**。
- 验证可用无头 Chrome + CDP：`window.game` 暴露实例，`game.paused = true` 后循环 `game.step(1/60)` 可快进模拟；`game.fireWith({speed, angle, a, birdKey, splitTime})` 可直接指定发射参数。

## 目录约定

```
index.html · css/app.css · js/{config,physics,render,game,main}.js
README.md · AGENTS.md · CHANGELOG.md
```
不新增构建配置、锁文件或 `node_modules`。

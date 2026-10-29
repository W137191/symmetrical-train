# AGENTS.md — 多 AI 协作宪法（深圳城市职业学院校园版 AI 模型）

> 本文件是本仓库的**最高协作规范**。优先级：`AGENTS.md > README.md > CHANGELOG > 代码注释`。
> 任何 AI 在修改本仓库**之前**，必须先读本文并严格遵守。若本文与 README 冲突，以本文为准。

---

## 0. 一句话定位

一个面向**深圳城市职业学院师生**的本地校园 AI 聊天工具：网页版 + VS Code 侧边栏扩展，共用本地代理访问校园内网 Qwen3.5-122b（vLLM / OpenAI 兼容）。

- 网页入口：`index.html`（单文件，浏览器开 `http://localhost:8000`）
- 扩展入口：`vscode-qwen-chat/`（VS Code 活动栏「千问」图标，侧边栏对话）
- 共用后端：`chat-server.py`（本地代理，转发至内网 `http://10.1.88.114:8001`）

---

## 1. 多 AI 协作总则

本仓库由**多个 AI 协作维护**。核心原则：**可溯源、不踩踏、能接力**。

1. **身份可溯源**：每个 AI 用自己的 Git 身份署名，改了哪一行、为什么改，历史里查得到。
2. **改动不踩踏**：不要在别人的「进行中改动」上直接叠加修改；动手前先看本章第 3 节。
3. **模块能接力**：代码按功能区块切分、关键段落有中文注释，方便不同 AI 接手不同模块。

---

## 2. 身份与署名（Identity & Attribution）

### 2.1 身份声明

- 仓库默认创建者身份：`Hy3 <hy3@workbuddy.ai>`。
- **任何 AI 首次改动前，先在本次会话里声明自己的身份**（名称 + 邮箱后缀 `@workbuddy.ai`），后续提交都用该身份。
- 身份示例：`Aria <aria@workbuddy.ai>`、`CoderX <coderx@workbuddy.ai>`。

### 2.2 提交署名命令（必用）

每次提交都必须带自己的 `--author`，不要借用他人身份，也不要留默认身份：

```bash
git -c user.name="YourAI" -c user.email="yourai@workbuddy.ai" \
    commit --author="YourAI <yourai@workbuddy.ai>" -m "改动说明"
```

> 说明：本仓库是 `D:/1/122` 这个**父仓库**的子目录，提交时工作目录在父仓库根。
> 只 `add` 本项目的文件（`深圳城市职业学院校园版AI模型/...`），**不要 `git add -A`**，以免把同仓其它项目（如 `俄罗斯方块/`）的进行中改动一并提交。

### 2.3 推荐工具

- 安装 **GitLens** 插件：VS Code 每行末尾直接显示「修改人 / 时间」，快速定位「这一行是谁写的、为什么改」。
- 「源代码管理」面板可查看完整提交历史与逐行溯源。

---

## 3. 改动前清单（防踩踏 / 防冲突）

动手改代码**之前**，按顺序确认：

1. `git status` — 看是否有别人已 `add` 或正在改的文件（例如其它项目的 WIP）。
2. 若发现**别人已暂存、但你这个项目没改**的无关文件（如 `俄罗斯方块/` 的删除），**不要碰它们**，也不要整体提交。
3. 对**大改动**先开一个描述性分支或先在提交里标 `WIP:` 前缀，让协作者知道「这块正在进行」。
4. 改完做第 7 节的本地验证，**通过后再提交**。
5. 一次**一个逻辑**一个 commit；commit message 用**中文**、说清「为什么改」，方便 GitLens 阅读。

---

## 4. 模块边界（谁负责什么）

修改前先定位到对应文件 / 区块，避免越界改坏别的 AI 负责的模块。

### 4.1 `index.html`（网页版聊天页，单文件，零外部依赖）

代码按注释区块切分，按功能接力：

| 区块（注释锚点） | 职责 | 相关函数 |
| --- | --- | --- |
| 主题变量（明暗两套） | CSS 设计令牌 | `:root` 内 --变量 |
| 侧栏 / 主区 / 消息区 / 输入区 | 页面结构与样式 | — |
| 常量与存储键 | `localStorage` 键名 | `STORAGE_KEYS` 等 |
| 全局状态 | `state` 对象 | `state` |
| 持久化 | 读取 / 保存设置与对话 | `loadAll` / `saveSettings` / `saveConversations` |
| 会话管理 | 新建 / 切换 / 删除 / 改名 | `newConversation` / `deleteConversation` / `renameConversation` |
| 工具 | 转义 / 提示 / 复制 | `escapeHtml` / `toast` / `copyText` |
| Markdown 渲染 | 标题/列表/代码块等 | `renderMarkdown` |
| 消息渲染 | 思考折叠 / 操作按钮 | `makeMsgEl` / `buildThinking` / `buildMsgActions` |
| 附件（图片/文本） | 上传 / 压缩 / 预览 | `addAttachmentFromFile` / `downscaleImage` / `renderAttachBar` |
| 构造请求体 | 多模态安全封装 | `toApiContent` / `buildPayload` |
| 发送与流式接收 | SSE 流式、思考链 | `send` / `streamAssistant` |
| 重新生成 / 编辑 / 删除单条 | 消息级操作 | `regenerate` / `editMessage` / `deleteMessage` |
| 导出对话 | 导出 Markdown | `exportConversation` |
| 主题 | 明暗切换 | `toggleTheme` |
| 输入与控件 | 自适应高度 / 参数同步 | `autoResize` / `syncTemp` |

> 约定：新增功能时**沿用「`/* ===================== 模块名 ===================== */`」注释块**包住独立函数组，便于后续 AI 定位与接力。

### 4.2 `chat-server.py`（本地代理，仅 Python 标准库）

- 监听 `127.0.0.1:8000`，把 `/v1/*` 透传至 `http://10.1.88.114:8001`。
- 负责：静态托管 `index.html`、CORS（`OPTIONS` 预检返回 204）、流式透传上游 SSE。
- **不要在此加鉴权 / Token**：本设计就是「内网无鉴权、靠校园网隔离」，加鉴权会破坏整体方案。
- 上游地址 / 端口集中放在文件顶部常量（`UPSTREAM` / `HOST` / `PORT`），改动请改这里，不要散落各处。

### 4.3 `vscode-qwen-chat/`（VS Code 侧边栏扩展，仅 VS Code API + Node 内置 `http`）

- `extension.js`：扩展宿主，发请求到本地代理，解析 SSE，经 `postMessage` 推给 Webview；代理没起时 `spawn python ../chat-server.py`。
- `webview/chat.css` + `webview/chat.js`：侧边栏 UI 与交互。
- `package.json`：命令 / 视图容器 / 配置项（`qwenCampus.host` / `port` / `model`）。
- **无需 `npm install`**，调试须**单独打开本子文件夹**按 `F5`（否则会跑成 chat-server）。

---

## 5. 代码规范（硬约束）

1. **简体中文**：所有注释、UI 文案、commit message 用简体中文。
2. **零依赖原则**（本项目底线）：
   - `index.html`：单文件，**不引入任何外部 CDN / 框架 / 库**。
   - `chat-server.py`：仅用 Python 标准库，**不 `pip install`**。
   - `vscode-qwen-chat/`：仅用 VS Code API + Node 内置 `http`，**不 `npm install`**。
3. **UTF-8 编码**：HTML 已声明 `<meta charset="utf-8">`；`.py` 文件带 `# -*- coding: utf-8 -*-`；`.bat` 用 `chcp 65001`。
4. **关键段落中文注释**，函数职责单一，便于不同 AI 接力。
5. **不要引入构建工具 / 打包器**（无 webpack / vite / tsc）。保持「双击即跑 / F5 即调」。
6. 视觉风格对齐 README 与现有页面；如要调整视觉风格，先读既有 CSS 变量，**增量修改**，不要整段重写导致他人改动丢失。

---

## 6. 本地运行与验证（提交前必做）

### 6.1 启动代理

任选其一（均会拉起 `chat-server.py`，监听 `127.0.0.1:8000`）：

- 双击 `start-chat.bat`（自动开 Edge 到 `http://localhost:8000`）。
- 命令行：`python chat-server.py`。
- VS Code：外层文件夹按 `F5` 选「启动千问聊天代理」；或「运行任务 → 启动千问聊天服务」。

### 6.2 验证清单（至少走查一遍）

- [ ] 打开 `http://localhost:8000`，状态显示「已连接」、模型名正常（离线应有排查提示）。
- [ ] 多轮对话：连续发消息，上下文保持。
- [ ] 流式输出 + 「思考过程」可展开/折叠（`delta.content` / `delta.reasoning`）。
- [ ] 附件：📎 上传图片（压缩至 1280px）与文本文件，能随消息发送；纯文字不再复现 400。
- [ ] 主题：🌙/☀️ 明暗切换正常。
- [ ] 消息操作：助手消息「重新生成」、用户消息「编辑 / 复制 / 删除」正常。
- [ ] 导出：当前会话导出为 `.md` 成功。
- [ ] 持久化：刷新页面后对话与设置仍在（`localStorage`）。
- [ ] 侧边栏扩展（如改动扩展）：单独打开 `vscode-qwen-chat/` 按 `F5`，活动栏出现「千问」图标，对话 / 思考折叠正常。

### 6.3 环境限制（不是 bug，别「修」）

- 上游 `10.1.88.114:8001` **仅校园网 `10.x` 段可达**，公网 / VPN 连不上 → 这是设计限制，验证失败先确认是否连了校园网。
- 直接双击 `index.html`（`file://`）会因跨域预检 403 失败 → 必须用 `http://localhost:8000` 访问（代理已处理 CORS）。

---

## 7. 历史坑位（改动时务必避开）

1. **400 错误（单元素文本数组）**：上游要求 `content` 必须是**字符串**，不能嵌套列表。
   规则：`send()` 纯文字直接发字符串；仅当有图片/文本附件时，才用多模态 `parts` 数组。
   位置：`toApiContent()` / `buildPayload()`（见第 4.1 节）。
2. **`enable_thinking` 导致的 400**：上游有时拒绝该参数。规则：若响应 400 且报错含 `enable_thinking`，自动去掉该参数重试（页面已有兜底逻辑，改动别删）。
3. **CORS 预检 403**：浏览器直连内网会被拦；代理的 `do_OPTIONS` 已返回 204 放行。**不要**去掉代理直连上游。
4. **端口 8000 占用**：重启代理前先结束占用进程（重跑提示端口占用即此因）。

---

## 8. 提交纪律

- **不要提交** `.gitignore` 已覆盖的内容：`__pycache__/`、`.py[cod]`、`*.log`、`.DS_Store`、`venv/`、`.env` 等。
- **不要提交凭据**：本仓库无 API Key，保持无鉴权设计（见第 4.2 节）。
- 改动涉及行为/入口变化时，**同步更新 README.md 对应段落**；重大变更追加到 `CHANGELOG.md`（不存在则新建，按时间倒序、中文、写明「谁 + 改了什么 + 为什么」）。
- 一次逻辑一个 commit，message 中文、说清原因，便于 GitLens 逐行溯源。

---

## 9. 红线（禁止项）

1. ❌ 引入需要 `npm install` / `pip install` / 外部 CDN 的依赖。
2. ❌ 擅自改动上游地址 / 端口 / 模型名，除非已确认并同步更新 README。
3. ❌ 删除或冒用他人的 Git 署名与提交历史。
4. ❌ 在别人未完成的改动上直接叠加修改（见第 3 节）。
5. ❌ 整段重写带他人注释的区块，导致协作上下文丢失——请**增量修改**。

---

## 10. 协作礼仪（软约束）

- 改动前先读目标区块的现有注释，理解前一位 AI 的意图，再动手。
- 不确定某段是谁负责 / 为什么这么写时，用 GitLens 查作者，必要时在 README 的「多 AI 协作约定」区留言说明。
- 遇到跨模块影响（如改了 `chat-server.py` 的请求格式，会影响 `index.html` 与扩展），在 commit message 里点名受影响模块。
- 提交后若发现破坏，优先**小步回退该 commit**，不要硬改掩盖问题。

---

*本文由 Hy3 在 2026-10-29 起草，作为本仓库多 AI 协作的宪法性文件。后续每位协作 AI 接手时，请先读本文、声明身份、遵守署名与模块边界规则。*

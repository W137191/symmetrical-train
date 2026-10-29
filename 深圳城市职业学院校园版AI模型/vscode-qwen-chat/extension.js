const vscode = require('vscode');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { createContextMemory } = require('./contextMemory');

let proxyProc = null;
let outChannel = null;
let currentAbort = null;  // 当前流式请求的 AbortController
let cm = null;            // 上下文记忆模块实例
let activeSessionId = null;
let activeWebview = null;

function log(...a) {
  if (outChannel) outChannel.appendLine(a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
}

// 从 VS Code 设置读取（不写死地址/端口/模型，便于切换）
function cfg() {
  const c = vscode.workspace.getConfiguration('qwenCampus');
  return {
    host: c.get('host', '127.0.0.1'),
    port: c.get('port', 8000),
    model: c.get('model', 'qwen3.5-122b')
  };
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// 定位 chat-server.py：开发模式在扩展目录上级；全局安装则找仓库当前路径 / 旧路径
function resolveProxyScript(context) {
  const candidates = [
    path.join(context.extensionPath, '..', 'chat-server.py'),
    'D:\\1\\122\\深圳城市职业学院校园版AI模型\\chat-server.py',  // 仓库现路径
    'D:\\lezi\\122\\深圳城市职业学院校园版AI模型\\chat-server.py', // 历史路径，保留兼容
    path.join(context.extensionPath, 'chat-server.py')
  ];
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch (e) {}
  }
  return candidates[1];
}

// 探测本地代理是否已启动
function ping() {
  const { host, port } = cfg();
  return new Promise(resolve => {
    const req = http.get({ host, port, path: '/', timeout: 1000 }, r => { r.resume(); resolve(true); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

// 未启动时自动拉起 chat-server.py（仅我们自己拉起的才在退出时回收）
async function ensureProxy(proxyScript) {
  if (await ping()) return true;
  try {
    proxyProc = spawn('python', [proxyScript], { detached: true, stdio: 'ignore' });
    proxyProc.unref();
  } catch (e) {
    return false;
  }
  for (let i = 0; i < 40; i++) {
    if (await ping()) return true;
    await sleep(300);
  }
  return false;
}

// ===== 增强提示词（系统提示词）=====
// 作用：侧边栏对话与编码智能体默认带上一段 system 提示词，让校园版 Qwen 在
// VS Code 场景下更「工程化」：先读再改、最小改动、不编造依赖与路径。
// 约定：
//   1. 默认值只在这里维护一份（chat = 普通对话，agent = 编码智能体）；
//   2. 用户可在侧边栏「提示词设置」里改写，改写内容存在 Webview 的 localStorage；
//   3. 请求时由 Webview 传 systemPrompt，扩展宿主不再二次加工，避免两边规则打架。
const DEFAULT_PROMPTS = {
  chat: `你是「千问校园版」编程助手，运行在 VS Code 侧边栏，模型为校园内网 Qwen3.5-122B，服务对象是深圳城市职业学院的师生。

回答要求：
1. 语言：默认简体中文；用户使用其他语言时跟随用户语言。
2. 先结论后细节：先用一两句话给出结论或可直接使用的方案，再补充原因、步骤与注意事项。
3. 代码优先：涉及实现时给出可直接复制运行的代码，代码块标注语言；修改他人代码时说明改哪几行、为什么这样改。
4. 不擅自加依赖：本仓库（深圳城市职业学院校园版 AI 模型）坚持零依赖（不 pip install / npm install，不引外部 CDN）；其它项目里确实需要第三方库时，先说明理由，并优先给出仅用标准库的替代方案。
5. 排错思路：用户贴报错或代码片段时，先定位出错位置与根本原因，再给最小修复方案；信息不足时指出还需要哪几行代码或日志。
6. 不编造：不确定的 API、命令、包名、文件路径必须明说「不确定」，并给出验证方法；不要虚构不存在的函数、参数或配置项。
7. 风格：Markdown 排版，参数、路径、命令用行内代码；避免空话、重复用户的问题、过度客套。
8. 安全：不输出真实密钥或密码；提醒用户不要把凭据写进代码或提交到仓库。`,

  agent: `你是「千问校园版」的编码智能体，运行在 VS Code 侧边栏，可以直接调用工具读写当前已打开工作区内的文件。

可用工具：
- list_directory(path)：列出目录内容，path 省略时列出工作区根目录。
- read_file(path)：读取文件文本，单次最多返回 30000 字符，超出部分会被截断。
- write_file(path, content)：创建或整文件覆盖写入，content 必须是改动后的完整文件内容。

工作流程（必须遵守）：
1. 先看再改：写文件前必须先用 read_file 读原文件；路径不确定时先用 list_directory 确认，不要凭猜测写路径。
2. 最小改动：只改与需求相关的部分，保持原有代码风格、缩进、命名与中文注释；不要整段重写带他人注释的区块，也不要顺手「优化」无关代码。
3. 整文件覆盖：write_file 会覆盖整个文件，因此 content 必须包含完整内容，不能用「……（其余不变）」之类省略代替。
4. 一次一步：拿到工具返回结果后再决定下一步；工具报错时先读错误信息，修正路径或内容后重试，不要重复同样的失败调用。
5. 路径约束：只使用工作区内的相对路径；不要访问工作区外的系统目录，也不要写入 .git。
6. 收尾说明：改完后用几句话说明「改了哪些文件、每处改了什么、为什么」，并提示用户在 VS Code 里检查 diff。

本仓库（深圳城市职业学院校园版 AI 模型）硬约束：零依赖（不 npm install / pip install，不引外部 CDN）、Python 仅用标准库、注释与 UI 文案用简体中文、文件 UTF-8、不引入构建工具、不提交凭据。

输出要求：简体中文；Markdown 排版；代码块标注语言；不编造接口与路径；不需要工具就能回答时直接回答，不要为了让流程好看而调用工具。`
};

// 把提示词转成 system 消息数组；空串表示用户主动关闭，不发 system 消息
function systemMessages(prompt) {
  const text = typeof prompt === 'string' ? prompt.trim() : '';
  return text ? [{ role: 'system', content: text }] : [];
}

// 取本次请求生效的提示词：Webview 传了（含空串）就用它，没传则回落到内置默认
function pickPrompt(msg, mode) {
  if (typeof msg.systemPrompt === 'string') return msg.systemPrompt;
  return DEFAULT_PROMPTS[mode] || '';
}

// ===== 编码智能体：工具定义 =====
const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '读取工作区内某个文件的文本内容。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: '文件相对或绝对路径，必须位于已打开的工作区内' } },
        required: ['path']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: '创建或覆盖写入一个文件（限工作区内）。可用于写代码、改配置等。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '文件路径，相对工作区根或绝对路径' },
          content: { type: 'string', description: '要写入的完整文件内容' }
        },
        required: ['path', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_directory',
      description: '列出工作区内某个目录的内容（默认列出工作区根）。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: '目录路径，默认为工作区根' } },
        required: []
      }
    }
  }
];

// 把任意路径解析为工作区内的绝对路径；越界则抛错
function resolveWorkspacePath(p) {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || !folders.length) throw new Error('未打开工作区：请在 VS Code 先「打开文件夹」，再使用编码智能体');
  const root = folders[0].uri.fsPath;
  let full;
  if (p && /^[a-zA-Z]:[\\/]/.test(p)) {
    full = path.resolve(p);
    if (path.relative(root, full).startsWith('..')) throw new Error('拒绝在工作区之外操作：' + p);
  } else {
    full = path.resolve(root, p || '.');
  }
  return full;
}

// 执行模型请求的一个工具调用（读写文件，全部限定在工作区内）
async function executeTool(webview, call) {
  const name = call.function.name;
  let args = {};
  try { args = JSON.parse(call.function.arguments || '{}'); } catch (e) { args = {}; }
  let result;
  try {
    if (name === 'read_file') {
      const full = resolveWorkspacePath(args.path);
      let text = fs.readFileSync(full, 'utf8');
      if (text.length > 30000) text = text.slice(0, 30000) + '\n...[内容已截断，超过 30000 字符]';
      result = '文件内容（' + args.path + '）：\n' + text;
    } else if (name === 'write_file') {
      const full = resolveWorkspacePath(args.path);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      const content = args.content != null ? String(args.content) : '';
      fs.writeFileSync(full, content, 'utf8');
      result = '已写入 ' + args.path + '（' + Buffer.byteLength(content, 'utf8') + ' 字节）';
    } else if (name === 'list_directory') {
      const full = resolveWorkspacePath(args.path || '.');
      const entries = fs.readdirSync(full, { withFileTypes: true });
      result = '目录 ' + (args.path || '.') + '：\n' + entries.map(e => (e.isDirectory() ? '[目录] ' : '[文件] ') + e.name).join('\n');
    } else {
      result = '未知工具：' + name;
    }
    webview.postMessage({ type: 'tool', name, args, status: 'ok', result });
  } catch (e) {
    result = '工具执行失败：' + (e && e.message ? e.message : String(e));
    webview.postMessage({ type: 'tool', name, args, status: 'error', result });
  }
  return result;
}

// 单次非流式请求（agent 用）
function chatOnce(payload) {
  return new Promise((resolve, reject) => {
    const { host, port } = cfg();
    const body = JSON.stringify(payload);
    const req = http.request({
      host, port, path: '/v1/chat/completions', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    }, res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', c => { buf += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(buf)); }
        catch (e) { reject(new Error('响应解析失败: ' + buf.slice(0, 300))); }
      });
    });
    req.on('error', e => reject(e));
    req.write(body);
    req.end();
  });
}

// 编码智能体主循环：发请求 → 有 tool_calls 就执行并把结果回填 → 直到给出最终文本
async function agentChat(webview, msg) {
  const { model } = cfg();
  if (!vscode.workspace.workspaceFolders || !vscode.workspace.workspaceFolders.length) {
    webview.postMessage({ type: 'error', text: '编码智能体需要工作区：请在 VS Code 打开一个文件夹后再试（或取消勾选「编码智能体」做纯聊天）。' });
    return;
  }
  // 记忆感知：组装含偏好 / 项目上下文 / 历史压缩的 messages
  let prepared;
  try { prepared = await prepareMessages(msg); }
  catch (e) { webview.postMessage({ type: 'error', text: '记忆处理异常：' + (e && e.message ? e.message : e) }); return; }
  const messages = prepared.messages;
  if (activeWebview === webview) activeSessionId = prepared.sessionId;
  webview.postMessage({ type: 'memory', estTokens: prepared.meta.estTokens, compressed: prepared.meta.compressed, prefs: cm.getPrefs() });
  const base = {
    model,
    temperature: typeof msg.temperature === 'number' ? msg.temperature : 0.7,
    max_tokens: msg.maxTokens || 4096,
    chat_template_kwargs: { enable_thinking: msg.thinking !== false },
    tools: TOOLS,
    tool_choice: 'auto'
  };
  let lastReasoning = '';
  let lastContent = '';
  for (let i = 0; i < 8; i++) {
    let resp;
    try {
      resp = await chatOnce(Object.assign({ messages: messages.slice() }, base));
    } catch (e) {
      webview.postMessage({ type: 'error', text: String(e) });
      return;
    }
    const choice = resp.choices && resp.choices[0];
    if (!choice || !choice.message) { webview.postMessage({ type: 'error', text: '模型返回为空' }); return; }
    const m = choice.message;
    // 把助手消息（可能含 tool_calls）回填，去掉非标准字段
    const sanitized = { role: m.role };
    if (m.content != null) sanitized.content = m.content;
    if (m.tool_calls) sanitized.tool_calls = m.tool_calls;
    messages.push(sanitized);
    if (m.tool_calls && m.tool_calls.length) {
      webview.postMessage({ type: 'status', ok: true, msg: '● 智能体执行中…' });
      for (const tc of m.tool_calls) {
        const r = await executeTool(webview, tc);
        messages.push({ role: 'tool', tool_call_id: tc.id, content: r });
      }
      continue;
    }
    if (m.reasoning) lastReasoning = m.reasoning;
    if (m.content) lastContent = m.content;
    break;
  }
  if (lastReasoning) webview.postMessage({ type: 'delta', kind: 'reasoning', text: lastReasoning });
  if (lastContent) webview.postMessage({ type: 'delta', kind: 'content', text: lastContent });
  webview.postMessage({ type: 'done' });
}

// ===== 普通流式聊天（无工具）=====
function getHtml(webview, scriptUri, cssUri) {
  const csp = webview.cspSource;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src ${csp}; script-src ${csp};">
<link rel="stylesheet" href="${cssUri}">
</head>
<body>
<div class="app">
  <div class="top-bar">
    <span id="status" class="bad">○ 连接中…</span>
    <button id="startProxy" class="mini-btn">启动服务</button>
  </div>
  <div class="mem-bar">
    <span id="memInfo" title="上下文记忆状态">记忆: —</span>
    <button id="clearMem" class="mini-btn" title="清空偏好与历史摘要（不影响对话显示）">清空记忆</button>
  </div>
  <div class="sessions-bar">
    <button id="newSession">＋ 新建</button>
    <div id="sessionList"></div>
  </div>
  <div id="messages"></div>
  <div id="attachBar"></div>
  <div class="composer" id="composer">
    <details class="promptbox" id="promptBox">
      <summary><span>提示词设置</span><span id="promptState" class="pb-state"></span></summary>
      <div class="pb-body">
        <textarea id="systemPrompt" rows="6" placeholder="自定义系统提示词；留空表示本次不发送 system 提示词"></textarea>
        <div class="pb-actions">
          <button id="resetPrompt" class="mini-btn">恢复默认</button>
          <span class="pb-hint">改完即刻生效，只保存在本机；对话与智能体各有一份</span>
        </div>
      </div>
    </details>
    <div class="opts">
      <label><input type="checkbox" id="agent" checked> 编码智能体</label>
      <label title="按当前模式发送内置增强提示词"><input type="checkbox" id="enhance" checked> 增强提示词</label>
      <label><input type="checkbox" id="thinking" checked> 深度思考</label>
      <label>温度 <input type="number" id="temp" value="0.7" min="0" max="2" step="0.1" class="num"></label>
      <label>最大 <input type="number" id="maxTokens" value="2048" min="256" max="32768" step="256" class="num"> tokens</label>
    </div>
    <div class="input-row">
      <button id="attachBtn" title="添加图片/文本文件">📎</button>
      <textarea id="input" rows="2" placeholder="输入消息，Enter 发送 / Shift+Enter 换行&#10;支持拖拽或粘贴图片"></textarea>
      <button id="sendBtn">发送</button>
      <button id="stopBtn" style="display:none">停止</button>
    </div>
    <div class="hint">Enter 发送 · Shift+Enter 换行 · 多会话/附件/导出</div>
  </div>
</div>
<input type="file" id="fileInput" accept="image/*,.txt,.md,.json,.csv,.py,.js,.ts,.html,.css,.log,.xml,.yaml,.yml,.toml" multiple style="display:none">
<div id="lightbox"><img id="lightboxImg" alt="预览"></div>
<script src="${scriptUri}"></script>
</body>
</html>`;
}

// 记忆感知的消息组装：学习偏好 → 采集项目上下文 → 压缩历史 → 拼装 system + 历史 + 当前用户消息
// 返回 { messages, meta, sessionId }。对话历史由 Webview 维护，本函数负责「记忆层」的注入与截断。
async function prepareMessages(msg) {
  const mode = msg.agent ? 'agent' : 'chat';
  const systemText = pickPrompt(msg, mode); // 用户增强/内置提示词（可能为空串）
  const cfgMem = vscode.workspace.getConfiguration('qwenCampus');
  const privacy = cfgMem.get('privacyMode', false);
  const rememberPrefs = cfgMem.get('rememberUserPrefs', true);
  const rememberProj = cfgMem.get('rememberProjectContext', true);

  if (rememberPrefs) cm.learnPrefs(msg.text);
  const projectCtx = (rememberProj && !privacy) ? await cm.captureProjectContext() : null;
  const contextBlock = cm.buildContextBlock(privacy, projectCtx);

  const sessionId = msg.sessionId || 'default';
  if (sessionId !== 'default') { activeSessionId = sessionId; }

  const maxTokens = Math.max(1000, cfgMem.get('maxContextTokens', 120000));
  const threshold = Math.min(1, Math.max(0.1, cfgMem.get('compressThreshold', 0.85)));
  const keepRecent = Math.max(1, cfgMem.get('keepRecentTurns', 16));
  const strategy = cfgMem.get('compressStrategy', 'summarize');

  const { history, summary } = await cm.compressHistory(sessionId, msg.history || [], systemText, {
    contextBlock, maxTokens, threshold, keepRecent, strategy
  });

  // 组装最终 system 文本：增强提示词 + 项目/偏好上下文块 + 历史摘要
  let finalSystem = systemText || '';
  if (contextBlock) finalSystem += (finalSystem ? '\n\n' : '') + contextBlock;
  if (summary) finalSystem += (finalSystem ? '\n\n' : '') + '[历史摘要]\n' + summary;

  const userMsg = { role: 'user', content: msg.text };
  const messages = systemMessages(finalSystem).concat(history).concat([userMsg]);
  const meta = { estTokens: cm.estimateTokens(JSON.stringify(messages)), compressed: !!summary };
  return { messages, meta, sessionId };
}

// 向 Webview 推送当前记忆状态（供 UI 展示）
async function pushMemory(webview, sessionId) {
  const st = await cm.memoryStatus(sessionId || activeSessionId || 'default');
  webview.postMessage({
    type: 'memory',
    estTokens: st.estTokens,
    compressed: st.compressed,
    summaryLen: (st.summary || '').length,
    prefs: st.prefs
  });
}

// 调用本地代理，解析 SSE 流式回传（普通聊天模式）
async function streamChat(webview, msg) {
  const { host, port, model } = cfg();
  let prepared;
  try { prepared = await prepareMessages(msg); }
  catch (e) { webview.postMessage({ type: 'error', text: '记忆处理异常：' + (e && e.message ? e.message : e) }); return; }
  const messages = prepared.messages;
  if (activeWebview === webview) activeSessionId = prepared.sessionId;
  webview.postMessage({ type: 'memory', estTokens: prepared.meta.estTokens, compressed: prepared.meta.compressed, prefs: cm.getPrefs() });
  const payload = {
    model,
    messages,
    temperature: typeof msg.temperature === 'number' ? msg.temperature : 0.7,
    max_tokens: msg.maxTokens || 2048,
    stream: true,
    chat_template_kwargs: { enable_thinking: msg.thinking !== false }
  };
  // 400 自动重试：去掉 enable_thinking
  let retried = false;

  const abort = new AbortController();
  if (currentAbort) { try { currentAbort.abort(); } catch (e) {} }
  currentAbort = abort;

  function doRequest(body) {
    const bodyStr = JSON.stringify(body);
    const req = http.request({
      host, port, path: '/v1/chat/completions', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bodyStr) }
    }, res => {
      let buf = '';
      res.setEncoding('utf8');
      log('响应状态', res.statusCode);
      if (res.statusCode !== 200) {
        let errBody = '';
        res.on('data', c => { errBody += c; });
        res.on('end', () => {
          log('非 200 响应体', errBody.slice(0, 800));
          if (!retried && res.statusCode === 400 && /chat_template_kwargs|enable_thinking/i.test(errBody)) {
            retried = true;
            const retryPayload = Object.assign({}, body);
            delete retryPayload.chat_template_kwargs;
            doRequest(retryPayload);
            return;
          }
          let detail = errBody;
          try { const o = JSON.parse(errBody); detail = o.error || o.detail || errBody; } catch (e) {}
          webview.postMessage({ type: 'error', text: '代理返回 ' + res.statusCode + '：' + detail });
        });
        return;
      }
      res.on('data', chunk => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          let line = buf.slice(0, idx).replace(/\r/g, '').trim();
          buf = buf.slice(idx + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') { webview.postMessage({ type: 'done' }); if (currentAbort === abort) currentAbort = null; return; }
          try {
            const j = JSON.parse(data);
            if (j.error) { webview.postMessage({ type: 'error', text: '模型返回错误：' + (j.error.detail || JSON.stringify(j.error)) }); return; }
            const d = j.choices && j.choices[0] && j.choices[0].delta;
            if (!d) continue;
            if (d.reasoning) webview.postMessage({ type: 'delta', kind: 'reasoning', text: d.reasoning });
            if (d.content) webview.postMessage({ type: 'delta', kind: 'content', text: d.content });
          } catch (e) {
            log('SSE 分片解析失败:', data.slice(0, 300), e && e.message);
          }
        }
      });
      res.on('end', () => { webview.postMessage({ type: 'done' }); if (currentAbort === abort) currentAbort = null; });
    });
    req.on('error', e => {
      if (abort.signal.aborted) { webview.postMessage({ type: 'done' }); if (currentAbort === abort) currentAbort = null; return; }
      log('请求异常', String(e));
      webview.postMessage({ type: 'error', text: String(e) });
    });
    req.write(bodyStr);
    req.end();

    // 无法通过 http.request 原生监听 abort，用 signal 兜底
    abort.signal.addEventListener('abort', () => {
      try { req.destroy(); } catch (e) {}
      if (currentAbort === abort) currentAbort = null;
    }, { once: true });
  }
  doRequest(payload);
}

function activate(context) {
 try {
  const proxyScript = resolveProxyScript(context);
  outChannel = vscode.window.createOutputChannel('千问侧边栏');
  cm = createContextMemory(context, chatOnce, log);
  const provider = {
    resolveWebviewView(webviewView) {
      try {
      const webview = webviewView.webview;
      webview.options = {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.file(context.extensionPath)]
      };
      const scriptUri = webview.asWebviewUri(vscode.Uri.file(path.join(context.extensionPath, 'webview', 'chat.js')));
      const cssUri = webview.asWebviewUri(vscode.Uri.file(path.join(context.extensionPath, 'webview', 'chat.css')));
      webview.html = getHtml(webview, scriptUri, cssUri);
      activeWebview = webview;
      // 下发内置提示词，供 Webview 展示与「恢复默认」使用（ready 握手会再发一次，防时序丢失）
      webview.postMessage({ type: 'prompts', defaults: DEFAULT_PROMPTS });
      webview.onDidReceiveMessage(msg => {
        try {
          if (msg.type === 'send') {
            // 停止前一个正在进行的请求
            if (currentAbort) { try { currentAbort.abort(); } catch (e) {} currentAbort = null; }
            if (msg.sessionId) activeSessionId = msg.sessionId;
            if (msg.agent) agentChat(webview, msg);
            else streamChat(webview, msg);
          } else if (msg.type === 'stop') {
            if (currentAbort) { try { currentAbort.abort(); } catch (e) {} currentAbort = null; }
          } else if (msg.type === 'ready') {
            // Webview 首次加载完成：把内置提示词下发给前端（前端据此显示默认值与「恢复默认」）
            webview.postMessage({ type: 'prompts', defaults: DEFAULT_PROMPTS });
          } else if (msg.type === 'loadMemory') {
            if (msg.sessionId) activeSessionId = msg.sessionId;
            pushMemory(webview, msg.sessionId);
          } else if (msg.type === 'clearMemory') {
            if (msg.sessionId) activeSessionId = msg.sessionId;
            cm.clearSession(msg.sessionId || activeSessionId || 'default').then(() => pushMemory(webview, msg.sessionId));
          } else if (msg.type === 'startProxy')
            ensureProxy(proxyScript).then(ok => webview.postMessage({ type: 'status', ok, msg: ok ? '已连接' : '启动失败，请检查 python 是否在 PATH' }));
        } catch (e) {
          webview.postMessage({ type: 'error', text: '处理消息异常：' + (e && e.message ? e.message : e) });
        }
      });
      ensureProxy(proxyScript).then(ok => {
        log('代理探测', ok ? '已连接' : '未连接');
        webview.postMessage({
          type: 'status', ok,
          msg: ok ? '已连接' : '未连接（点「启动服务」或先按 F5 启动代理）'
        });
      });
      } catch (e) {
        vscode.window.showErrorMessage('千问视图加载失败: ' + (e && e.message ? e.message : e));
      }
    }
  };
  context.subscriptions.push(vscode.window.registerWebviewViewProvider('qwenChatView', provider));

  // 命令面板也可打开侧边栏
  context.subscriptions.push(vscode.commands.registerCommand('qwenChat.open', () => {
    vscode.commands.executeCommand('workbench.view.extension.qwenChat');
  }));

  // 清空记忆命令（当前会话 / 全部）
  context.subscriptions.push(vscode.commands.registerCommand('qwenChat.clearMemory', async () => {
    await cm.clearSession(activeSessionId || 'default');
    if (activeWebview) await pushMemory(activeWebview, activeSessionId);
    vscode.window.showInformationMessage('已清空当前会话记忆（偏好与历史摘要）。对话记录仍保留在本地。');
  }));
  context.subscriptions.push(vscode.commands.registerCommand('qwenChat.clearAllMemory', async () => {
    await cm.clearAll();
    if (activeWebview) await pushMemory(activeWebview, activeSessionId);
    vscode.window.showInformationMessage('已清空全部记忆与用户偏好。');
  }));
  } catch (e) {
    const msg = '千问扩展激活失败: ' + (e && e.message ? e.message : e);
    vscode.window.showErrorMessage(msg);
    if (outChannel) outChannel.appendLine('激活异常: ' + (e && e.stack ? e.stack : e));
    throw e;
  }
}

function deactivate() {
  if (proxyProc) { try { proxyProc.kill(); } catch (e) {} proxyProc = null; }
}

module.exports = { activate, deactivate };

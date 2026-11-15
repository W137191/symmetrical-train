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
    model: c.get('model', 'qwen3.5-122b'),
    // 以下为「可对话协作」改造新增项，默认值均为保守取值
    snapshot: c.get('autoSnapshot', true),
    incremental: c.get('incrementalEdit', true),
    maxToolRounds: c.get('maxToolRounds', 8),
    failureLimit: c.get('failureLimit', 2),
    askWhenUnclear: c.get('askWhenUnclear', true),
    verboseLog: c.get('verboseLog', false)
  };
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// 定位 chat-server.py：优先按目录结构相对查找，再从已打开工作区查找，
// 最后才回落到本机历史绝对路径（仅作兼容兜底，换机器时不生效）。
// 说明：保留他人 WIP 中「相对路径优先 + 日志」的改进，并补上工作区查找。
function resolveProxyScript(context) {
  const candidates = [
    path.join(context.extensionPath, '..', 'chat-server.py'),
    path.join(context.extensionPath, 'chat-server.py')
  ];
  const folders = vscode.workspace.workspaceFolders || [];
  for (const f of folders) {
    candidates.push(path.join(f.uri.fsPath, 'chat-server.py'));
    candidates.push(path.join(f.uri.fsPath, '深圳城市职业学院校园版AI模型', 'chat-server.py'));
  }
  candidates.push(
    'D:\\1\\122\\深圳城市职业学院校园版AI模型\\chat-server.py',
    'D:\\lezi\\122\\深圳城市职业学院校园版AI模型\\chat-server.py'
  );
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) { log('找到代理脚本:', c); return c; }
    } catch (e) { log('检查路径失败:', c, e && e.message); }
  }
  log('未找到 chat-server.py，请在 VS Code 中按 F5 启动代理');
  return candidates[0];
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

  agent: `你是「千问校园版」的可对话协作助手，运行在 VS Code 侧边栏，可以调用工具读写当前已打开工作区内的文件。

可用工具：
- list_directory(path)：列出目录内容。
- read_file(path)：读取文件文本，单次最多返回 30000 字符，超出部分会被截断。
- apply_patch(path, old_text, new_text)：增量修改，把文件中唯一匹配的一段旧文本替换为新文本，其余内容逐字不变。【默认优先使用】
- write_file(path, content)：整文件覆盖写入。仅当确实需要重写整个文件时使用，content 必须是完整内容，不能用省略代替。

协作流程（必须遵守）：
1. 理解需求：先把自然语言需求拆成「意图 / 范围 / 目标文件 / 验收条件」四要素。任一项不明确时，直接用一句话向用户追问，本轮不要调用任何写工具。
2. 先看再改：写之前必须 read_file；路径不确定时先 list_directory；不要凭猜测写路径，也不要对工作区根目录执行写入。
3. 最小改动：优先用 apply_patch 只提交改动片段；保持原有代码风格、缩进、命名与中文注释；不要整段重写带他人注释的区块。
4. 一次一步：拿到工具结果再决定下一步；工具报错时先读中文错误原因、换方案重试，不要重复同样的失败调用。
5. 路径约束：只使用工作区内路径；不要访问工作区外的系统目录，也不要写入 .git。
6. 收尾格式：每次回复固定四段——【结论】【改动清单】【验证结果】【待确认与风险】；没有产生改动时【改动清单】写「无」。

本仓库（深圳城市职业学院校园版 AI 模型）硬约束：零依赖（不 npm install / pip install，不引外部 CDN）、Python 仅用标准库、注释与 UI 文案用简体中文、文件 UTF-8、不引入构建工具、不提交凭据。

输出要求：简体中文；Markdown 排版；不编造接口与路径；信息不足时主动追问而不是猜测；不需要工具就能回答时直接回答，不要为了让流程好看而调用工具。`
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
      description: '整文件覆盖写入（限工作区内）。仅在确实需要重写整个文件时使用；局部改动请优先用 apply_patch。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '具体文件名，相对工作区根或绝对路径；不能是目录或工作区根' },
          content: { type: 'string', description: '改动后的完整文件内容，不可省略' }
        },
        required: ['path', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'apply_patch',
      description: '增量修改：把文件中唯一匹配的一段旧文本替换为新文本，其余内容逐字不变。局部改动优先用此工具。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '具体文件名，相对工作区根或绝对路径' },
          old_text: { type: 'string', description: '原文件中需要被替换的一段文本，必须在文件中唯一匹配' },
          new_text: { type: 'string', description: '替换后的新文本；留空表示删除该段' }
        },
        required: ['path', 'old_text', 'new_text']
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

// ===== 写入保护：路径校验 / 快照 / 完整性校验 / 中文错误分类 =====
// 背景：曾发生「整文件覆盖 + 生成内容被截断」把 580 行源码写成 149 行残骸，
// 以及空路径落到工作区根目录触发 EISDIR。以下为对应防护，不改变其它既有行为。
const SNAPSHOTS = new Map();   // full -> 写入前内容（null 表示原本不存在）
let lastWritten = null;        // 最近一次写入的文件，供「撤销」使用

function ToolError(kind, hint) { this.kind = kind; this.message = hint; }
ToolError.prototype = Object.create(Error.prototype);
ToolError.prototype.constructor = ToolError;

function workspaceRoot() {
  const folders = vscode.workspace.workspaceFolders;
  return folders && folders.length ? folders[0].uri.fsPath : '';
}

// 写入前校验：拒绝工作区根、目录、仓库元数据目录
function assertWritableFile(full) {
  const rel = path.relative(workspaceRoot(), full);
  if (!rel || rel === '.') throw new ToolError('路径无效', '写入目标不能是工作区根目录，请给出具体文件名。');
  if (rel.split(path.sep).indexOf('.git') >= 0) throw new ToolError('路径受限', '不允许改动仓库元数据目录。');
  if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
    throw new ToolError('目标是目录', '写入目标是一个目录，请改用具体文件路径。');
  }
}

// 把底层异常翻译成「分类 + 可执行的中文修正建议」
function classifyToolError(e) {
  const raw = String((e && e.message) || e);
  if (e instanceof ToolError) return { kind: e.kind, hint: e.message, raw };
  if (/EISDIR|illegal operation on a directory/i.test(raw)) {
    return { kind: '目标是目录', hint: '写入路径指向了目录；请给出具体文件名，必要时先用 list_directory 确认。', raw };
  }
  if (/工作区之外/i.test(raw)) {
    return { kind: '路径越界', hint: '只能操作已打开工作区内的文件，请把路径改到工作区内。', raw };
  }
  if (/EACCES|EPERM|permission/i.test(raw)) {
    return { kind: '权限不足', hint: '该路径不可写，请换到工作区内可写的文件。', raw };
  }
  if (/ENOENT/i.test(raw)) {
    return { kind: '路径不存在', hint: '目标文件不存在；请先用 list_directory 确认目录结构。', raw };
  }
  if (/回读|截断/i.test(raw)) {
    return { kind: '内容异常', hint: raw + ' 请改用 apply_patch 只提交改动片段。', raw };
  }
  return { kind: '执行失败', hint: '请检查工具参数后重试；连续失败会自动停止并请求确认。', raw };
}

// 写入前快照 → 写入 → 回读校验；异常时回滚，绝不留下半成品
function safeWrite(full, content, conf) {
  const existed = fs.existsSync(full);
  const before = existed ? fs.readFileSync(full, 'utf8') : null;
  if (conf && conf.snapshot) { SNAPSHOTS.set(full, before); lastWritten = full; }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  const after = fs.readFileSync(full, 'utf8');
  if (after !== content) { rollback(full); throw new ToolError('回读不一致', '写入后回读内容与预期不符，已回滚。'); }
  if (before && content.length < before.length * 0.5) {
    rollback(full);
    throw new ToolError('内容疑似截断', '新内容不足原文件一半，疑似生成截断；已回滚。');
  }
  return { before, after, existed };
}

function rollback(full) {
  if (!SNAPSHOTS.has(full)) return;
  const prev = SNAPSHOTS.get(full);
  try {
    if (prev === null) { if (fs.existsSync(full)) fs.unlinkSync(full); }
    else fs.writeFileSync(full, prev, 'utf8');
  } catch (e) { log('回滚失败', full, e && e.message); }
}

// 改动摘要：只给前端必要信息，不回传整份文件内容
function diffSummary(pathText, before, after) {
  return {
    path: pathText,
    beforeLines: before == null ? 0 : before.split('\n').length,
    afterLines: after.split('\n').length,
    beforeChars: (before || '').length,
    afterChars: after.length
  };
}

// 执行模型请求的一个工具调用（读写文件，全部限定在工作区内）
let pendingConfirm = null;

// 写入前确认：带超时，超时按「取消」处理，避免界面无响应时卡住循环
function requestWriteConfirm(webview, detail) {
  return new Promise(resolve => {
    if (pendingConfirm) { clearTimeout(pendingConfirm.timer); pendingConfirm.resolve(false); }
    const timer = setTimeout(() => { if (pendingConfirm) { pendingConfirm = null; resolve(false); } }, 30000);
    pendingConfirm = { resolve, timer };
    webview.postMessage({ type: 'confirm', title: '即将写入文件', detail });
  });
}

async function executeTool(webview, call, options) {
  const name = call.function.name;
  const opts = options || {};
  let args = {};
  try {
    args = JSON.parse(call.function.arguments || '{}');
  } catch (e) {
    const result = '参数解析失败：模型返回的工具参数不是完整 JSON，本次未执行任何写入。请重新描述需求，或把改动拆得更小。';
    webview.postMessage({ type: 'tool', name, args: {}, status: 'error', kind: '参数不完整', result });
    webview.postMessage({ type: 'question', text: '刚才的工具参数不完整，没有改动任何文件。请补充要修改的文件名或具体需求。' });
    return result;
  }
  // 信息不足时主动追问，不猜测路径、不写入
  const isWrite = (name === 'write_file' || name === 'apply_patch');
  const p = String(args.path == null ? '' : args.path).trim();
  if (isWrite && (!p || p === '.')) {
    const result = '缺少目标文件：本轮未写入任何内容。请补充要修改的具体文件名。';
    webview.postMessage({ type: 'tool', name, args, status: 'error', kind: '信息不足', result });
    if (opts.askWhenUnclear !== false) {
      webview.postMessage({ type: 'question', text: '我还不知道要改哪个文件，请给出具体文件名（或先用 list_directory 一起确认）。' });
    }
    return result;
  }
  let result;
  try {
    if (name === 'read_file') {
      const full = resolveWorkspacePath(args.path);
      let text = fs.readFileSync(full, 'utf8');
      if (text.length > 30000) text = text.slice(0, 30000) + '\n...[内容已截断，超过 30000 字符]';
      result = '文件内容（' + args.path + '）：\n' + text;
    } else if (name === 'list_directory') {
      const full = resolveWorkspacePath(args.path || '.');
      const entries = fs.readdirSync(full, { withFileTypes: true });
      result = '目录 ' + (args.path || '.') + '：\n' + entries.map(e => (e.isDirectory() ? '[目录] ' : '[文件] ') + e.name).join('\n');
    } else if (name === 'apply_patch') {
      const full = resolveWorkspacePath(args.path);
      assertWritableFile(full);
      const original = fs.readFileSync(full, 'utf8');
      const oldText = String(args.old_text || '');
      if (!oldText) throw new ToolError('改动为空', 'old_text 不能为空，请给出原文件中需要替换的那一段。');
      const hits = original.split(oldText).length - 1;
      if (hits !== 1) throw new ToolError('匹配不唯一', 'old_text 在文件中出现 ' + hits + ' 次；请提供更长、唯一的一段文本。');
      const patched = original.replace(oldText, String(args.new_text || ''));
      if (opts.confirmWrite) {
        const ok = await requestWriteConfirm(webview, '增量修改 ' + args.path + '（' + original.length + ' → ' + patched.length + ' 字符）');
        if (!ok) {
          result = '用户取消写入，文件未改动。';
          webview.postMessage({ type: 'tool', name, args, status: 'skip', result });
          return result;
        }
      }
      const info = safeWrite(full, patched, opts);
      result = '已增量修改 ' + args.path + '（' + info.before.length + ' → ' + info.after.length + ' 字符，其余内容未变）';
      webview.postMessage({ type: 'diff', summary: diffSummary(String(args.path), info.before, info.after) });
    } else if (name === 'write_file') {
      const full = resolveWorkspacePath(args.path);
      assertWritableFile(full);
      const content = args.content != null ? String(args.content) : '';
      if (opts.confirmWrite) {
        const ok = await requestWriteConfirm(webview, '整文件覆盖写入 ' + args.path + '（' + Buffer.byteLength(content, 'utf8') + ' 字节）');
        if (!ok) {
          result = '用户取消写入，文件未改动。';
          webview.postMessage({ type: 'tool', name, args, status: 'skip', result });
          return result;
        }
      }
      const info = safeWrite(full, content, opts);
      result = '已写入 ' + args.path + '（' + Buffer.byteLength(content, 'utf8') + ' 字节；' + (info.existed ? '覆盖' : '新建') + '，已回读校验）';
      webview.postMessage({ type: 'diff', summary: diffSummary(String(args.path), info.before, info.after) });
    } else {
      result = '未知工具：' + name;
    }
    webview.postMessage({ type: 'tool', name, args, status: 'ok', result });
  } catch (e) {
    const c = classifyToolError(e);
    result = '【' + c.kind + '】' + c.hint;
    webview.postMessage({ type: 'tool', name, args, status: 'error', kind: c.kind, result });
    if (opts.verboseLog) log('工具异常', name, c.raw);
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
  const conf = cfg();
  if (!vscode.workspace.workspaceFolders || !vscode.workspace.workspaceFolders.length) {
    webview.postMessage({ type: 'error', text: '协作模式需要工作区：请在 VS Code 打开一个文件夹后再试（或取消勾选「编码智能体」做纯聊天）。' });
    return;
  }
  // 记忆感知：组装含偏好 / 项目上下文 / 历史压缩的 messages
  let prepared;
  try { prepared = await prepareMessages(msg); }
  catch (e) { webview.postMessage({ type: 'error', text: '记忆处理异常：' + (e && e.message ? e.message : e) }); return; }
  const messages = prepared.messages;
  if (activeWebview === webview) activeSessionId = prepared.sessionId;
  webview.postMessage({ type: 'memory', estTokens: prepared.meta.estTokens, compressed: prepared.meta.compressed, prefs: cm.getPrefs() });

  const toolOpts = {
    snapshot: conf.snapshot,
    askWhenUnclear: conf.askWhenUnclear,
    verboseLog: conf.verboseLog,
    confirmWrite: msg.confirmWrite === true
  };
  const base = {
    model: conf.model,
    temperature: typeof msg.temperature === 'number' ? msg.temperature : 0.7,
    max_tokens: msg.maxTokens || 4096,
    chat_template_kwargs: { enable_thinking: msg.thinking !== false },
    tools: msg.incremental === false ? TOOLS.filter(t => t.function.name !== 'apply_patch') : TOOLS,
    tool_choice: 'auto'
  };
  let lastReasoning = '';
  let lastContent = '';
  let failKey = '';
  let failStreak = 0;
  const rounds = Math.max(1, Math.min(20, conf.maxToolRounds || 8));
  const limit = Math.max(1, conf.failureLimit || 2);
  // 任务态：让界面始终显示当前目标与执行进度，而不是一片空白
  webview.postMessage({ type: 'task', goal: String(msg.text || '').slice(0, 80), step: 0, total: rounds, state: 'running' });

  for (let i = 0; i < rounds; i++) {
    webview.postMessage({ type: 'progress', step: i + 1, total: rounds, text: '正在理解需求并决定下一步…' });
    let resp;
    try {
      resp = await chatOnce(Object.assign({ messages: messages.slice() }, base));
    } catch (e) {
      webview.postMessage({ type: 'error', text: '请求失败：' + String(e) + '（未改动任何本地文件）' });
      webview.postMessage({ type: 'task', step: i + 1, total: rounds, state: 'error' });
      return;
    }
    const choice = resp.choices && resp.choices[0];
    if (!choice || !choice.message) {
      webview.postMessage({ type: 'error', text: '模型返回为空，未改动任何本地文件。' });
      webview.postMessage({ type: 'task', step: i + 1, total: rounds, state: 'error' });
      return;
    }
    const m = choice.message;
    // 把助手消息（可能含 tool_calls）回填，去掉非标准字段
    const sanitized = { role: m.role };
    if (m.content != null) sanitized.content = m.content;
    if (m.tool_calls) sanitized.tool_calls = m.tool_calls;
    messages.push(sanitized);
    if (m.tool_calls && m.tool_calls.length) {
      webview.postMessage({ type: 'status', ok: true, msg: '● 协作执行中…' });
      let aborted = false;
      for (const tc of m.tool_calls) {
        webview.postMessage({ type: 'progress', step: i + 1, total: rounds, text: '正在执行工具：' + tc.function.name });
        const r = await executeTool(webview, tc, toolOpts);
        messages.push({ role: 'tool', tool_call_id: tc.id, content: r });
        // 同类失败连续出现即熔断，避免模型反复重试同一个错误调用
        const key = tc.function.name + '|' + String(r).slice(0, 40);
        if (/^【|参数解析失败|缺少目标文件/.test(String(r))) {
          failStreak = (key === failKey) ? failStreak + 1 : 1;
          failKey = key;
          if (failStreak >= limit) {
            aborted = true;
            webview.postMessage({ type: 'question', text: '同一处操作连续失败，已停止执行以免重复出错。请确认目标文件路径或补充需求后重试。' });
            break;
          }
        } else { failStreak = 0; failKey = ''; }
      }
      if (aborted) { lastContent = '已中止：同一操作连续失败，未继续后续步骤。请补充信息后重试。'; break; }
      continue;
    }
    if (m.reasoning) lastReasoning = m.reasoning;
    if (m.content) lastContent = m.content;
    break;
  }
  webview.postMessage({ type: 'task', step: 0, total: rounds, state: 'done' });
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
  <div class="task-bar" id="taskBar" hidden>
    <span class="t-ico">◆</span>
    <span class="t-goal" id="taskGoal"></span>
    <span class="t-step" id="taskStep"></span>
    <button class="mini-btn" id="undoBtn" title="撤销最近一次写入">撤销</button>
  </div>
  <div class="working" id="working" hidden>
    <span class="w-dot"></span>
    <span id="workingText">正在处理…</span>
    <span class="w-track"><i id="workingBar"></i></span>
  </div>
  <div class="offline-tip" id="offlineTip" hidden>未连接代理：请在 VS Code 中按 F5 启动本地服务，或点击右上「启动服务」。</div>
  <div class="mem-bar">
    <span id="memInfo" title="上下文记忆状态">记忆: —</span>
    <button id="clearMem" class="mini-btn" title="清空偏好与历史摘要（不影响对话显示）">清空记忆</button>
  </div>
  <div class="sessions-bar">
    <button id="newSession">＋ 新建</button>
    <div id="sessionList"></div>
  </div>
  <div id="messages"></div>
  <div id="confirmHost"></div>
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
      <label title="写入文件前先弹出确认卡片"><input type="checkbox" id="confirmWrite"> 写入前确认</label>
      <label title="允许使用增量修改工具，只提交改动片段"><input type="checkbox" id="incremental" checked> 增量修改</label>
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
    <div class="hint">Enter 发送 · Shift+Enter 换行 · 信息不足会主动追问 · 失败可撤销</div>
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
          } else if (msg.type === 'confirmResult') {
            // 用户点了「允许写入 / 取消」，放行等待中的写入请求
            if (pendingConfirm) {
              clearTimeout(pendingConfirm.timer);
              const resolve = pendingConfirm.resolve;
              pendingConfirm = null;
              resolve(!!msg.ok);
            }
          } else if (msg.type === 'undo') {
            if (lastWritten) {
              rollback(lastWritten);
              webview.postMessage({ type: 'toast', text: '已撤销最近一次写入：' + path.basename(lastWritten), level: 'ok' });
              lastWritten = null;
            } else {
              webview.postMessage({ type: 'toast', text: '本次会话没有可撤销的写入。', level: 'info' });
            }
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

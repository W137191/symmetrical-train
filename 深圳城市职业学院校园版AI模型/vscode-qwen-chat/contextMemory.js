'use strict';
/**
 * contextMemory.js — VS Code 校园版 AI 插件的「上下文记忆」模块
 * =====================================================================
 * 职责：
 *   1. 用户偏好学习（语言 / 详略 / 代码倾向 / 称呼，本地持久化）
 *   2. 当前项目上下文采集（文件结构 / 打开文件 / 语言 / Git 分支，隐私过滤）
 *   3. 历史压缩 / 截断（超出模型上下文窗口时遗忘旧内容或滚动摘要）
 *   4. 会话隔离（按 sessionId 分别保存历史摘要，互不串档）
 *   5. 隐私边界（不读文件内容、排除密钥、可一键清除、隐私模式）
 *
 * 存储：vscode.workspaceState（工作区内本地持久化，绝不外传第三方）。
 *       对话文本仅在调用模型时经本地代理发往校园内网 Qwen 服务。
 *
 * 接口（见下方 @typedef 与工厂返回对象）：
 *   createContextMemory(context, chatOnce?, log?) -> ContextMemory
 */

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

// ============================ 类型定义 ============================

/**
 * @typedef {Object} UserPrefs 用户偏好（从对话中学习，本地存储）
 * @property {('中文'|'English'|string)} [language] 偏好交流语言
 * @property {('short'|'normal'|'detailed')} [verbosity] 详略程度
 * @property {boolean} [codeOnly] 是否只要代码
 * @property {string} [name] 用户称呼
 */

/**
 * @typedef {Object} ProjectContext 当前项目上下文（仅结构信息，不含文件内容）
 * @property {string} workspaceName 工作区目录名
 * @property {string[]} tree 文件树（相对路径，已过滤敏感项）
 * @property {string[]} openFiles 当前打开的文件（相对路径）
 * @property {string|null} activeLanguage 活动编辑器语言 ID
 * @property {string|null} gitBranch 当前 Git 分支名
 */

/**
 * @typedef {Object} CompressResult 压缩结果
 * @property {Array<{role:string,content:(string|Array)}>} history 压缩后的历史（已剔除/摘要旧内容）
 * @property {string|null} summary 滚动历史摘要
 * @property {boolean} compressed 是否触发了压缩
 */

/**
 * @typedef {Object} ContextMemory 记忆模块对外接口
 * @property {(text:(string|Array)) => UserPrefs} learnPrefs 从用户消息中学习并更新偏好
 * @property {() => UserPrefs} getPrefs 读取当前偏好
 * @property {() => Promise<?ProjectContext>} captureProjectContext 采集当前项目上下文
 * @property {(privacy:boolean, projectCtx:?ProjectContext) => string} buildContextBlock 生成偏好+项目上下文的系统提示文本
 * @property {(sessionId:string, history:Array, systemText:string, opts:object) => Promise<CompressResult>} compressHistory 对历史做截断/压缩
 * @property {(sessionId:string) => Promise<{estTokens:number,compressed:boolean,summary:?string,prefs:UserPrefs}>} memoryStatus 当前记忆状态（供 UI 展示）
 * @property {(sessionId:string) => Promise<void>} clearSession 清空单个会话的记忆（摘要+偏好保留全局）
 * @property {() => Promise<void>} clearAll 清空全部记忆与偏好
 * @property {(text:string) => number} estimateTokens 令牌估算（启发式）
 */

// ============================ 常量 ============================

const STORE_PREFS = 'qwenCampus.prefs';        // UserPrefs
const STORE_MEM = 'qwenCampus.memSessions';    // { [sessionId]: { summary, updatedAt } }

// 隐私过滤：排除密钥类文件（仅采集文件名，绝不读内容）
const SECRET_RE = /(^|\/|\\)(\.env(\.[\w]+)?|.*\.key$|.*\.pem$|.*\.token$|.*secret.*|credentials\.json|id_rsa|id_ed25519|.*\.pfx$)/i;
// 忽略的目录
const IGNORE_DIRS = new Set([
  '.git', 'node_modules', 'out', 'dist', 'build', '.vscode', '.idea',
  'bin', 'obj', '__pycache__', '.cache', '.next', '.nuxt', 'vendor', '.venv', 'venv'
]);
const MAX_TREE_DEPTH = 4;

// ============================ 令牌估算 ============================
// 启发式：CJK 按 ~1 token/字；其它字符按 ~4 字符/token。足够做预算触发与压缩判断。
function estimateTokens(text) {
  const t = extractText(text);
  if (!t) return 0;
  let cjk = 0, other = 0;
  for (const ch of t) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x4e00 && cp <= 0x9fff) cjk++;
    else if (/\s/.test(ch)) { /* 空白不计 */ }
    else other++;
  }
  return Math.ceil(cjk + other / 4);
}

// 多模态内容（字符串或 [{type,text|image_url}] 数组）统一抽出可估算/摘要的文本
function extractText(content) {
  if (content == null) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map(p => {
      if (p == null) return '';
      if (typeof p === 'string') return p;
      if (p.type === 'text') return p.text || '';
      if (p.type === 'file') return '【文件 ' + (p.name || '') + '】\n' + (p.text || '');
      if (p.type === 'image' || p.image_url) return '[图片]';
      return p.text || '';
    }).join('\n');
  }
  return String(content);
}

// ============================ 工厂 ============================

/**
 * 创建上下文记忆模块实例。
 * @param {vscode.ExtensionContext} context 扩展上下文（提供 workspaceState 持久化）
 * @param {(payload:object)=>Promise<object>} [chatOnce] 可选：用于「模型压缩摘要」的同步请求钩子
 * @param {(...a:any[])=>void} [log] 可选：日志函数
 * @returns {ContextMemory}
 */
function createContextMemory(context, chatOnce, log) {
  const ws = (context && context.workspaceState) || null;
  const memFallback = {};
  const L = log || (() => {});

  const loadPrefs = () => (ws ? (ws.get(STORE_PREFS, {}) || {}) : memFallback.prefs || (memFallback.prefs = {}));
  const savePrefs = (p) => (ws ? ws.update(STORE_PREFS, p) : (memFallback.prefs = p, Promise.resolve()));
  const loadMem = () => (ws ? (ws.get(STORE_MEM, {}) || {}) : memFallback.mem || (memFallback.mem = {}));
  const saveMem = (m) => (ws ? ws.update(STORE_MEM, m) : (memFallback.mem = m, Promise.resolve()));

  const settings = () => vscode.workspace.getConfiguration('qwenCampus');

  // -------------------- 项目上下文采集（隐私过滤） --------------------
  async function captureProjectContext() {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || !folders.length) return null;
    const root = folders[0];
    const rootPath = root.uri.fsPath;
    const tree = [];
    let count = 0;
    const maxFiles = Math.max(20, settings().get('maxProjectFiles', 200));

    function walk(dir, depth, prefix) {
      if (depth > MAX_TREE_DEPTH || count >= maxFiles) return;
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
      catch (e) { return; }
      entries.sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      for (const e of entries) {
        if (count >= maxFiles) break;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (IGNORE_DIRS.has(e.name)) continue;
          tree.push(prefix + e.name + '/');
          count++;
          walk(full, depth + 1, prefix + '  ');
        } else {
          if (SECRET_RE.test(e.name)) continue; // 排除密钥文件，且绝不包含内容
          tree.push(prefix + e.name);
          count++;
        }
      }
    }
    walk(rootPath, 0, '');

    const openFiles = (vscode.window.visibleTextEditors || [])
      .map(ed => { const rel = path.relative(rootPath, ed.document.uri.fsPath); return (rel && !rel.startsWith('..')) ? rel : null; })
      .filter(Boolean).slice(0, 10);
    const active = vscode.window.activeTextEditor;
    const activeLanguage = active ? active.document.languageId : null;
    let gitBranch = null;
    try {
      const head = fs.readFileSync(path.join(rootPath, '.git', 'HEAD'), 'utf8').trim();
      if (head.startsWith('ref:')) gitBranch = head.slice(5).split('/').slice(2).join('/');
      else gitBranch = head.slice(0, 8);
    } catch (e) { /* 非 git 仓库 */ }

    return { workspaceName: path.basename(rootPath), tree, openFiles, activeLanguage, gitBranch };
  }

  // -------------------- 上下文块（偏好 + 项目上下文） --------------------
  function buildContextBlock(privacy, projectCtx) {
    if (privacy) return '';
    const prefs = loadPrefs();
    const items = [];
    if (prefs.language) items.push('用户偏好用「' + prefs.language + '」交流');
    if (prefs.verbosity === 'short') items.push('回答尽量简洁');
    else if (prefs.verbosity === 'detailed') items.push('可详细展开并配示例');
    if (prefs.codeOnly) items.push('优先直接给代码、少解释');
    if (prefs.name) items.push('可称呼用户为『' + prefs.name + '』');
    let block = '';
    if (items.length) block += '【用户偏好】' + items.join('；') + '。\n';
    if (projectCtx) {
      block += '【当前项目上下文】（仅目录结构，不含文件内容）\n';
      block += '项目名: ' + projectCtx.workspaceName + '\n';
      if (projectCtx.gitBranch) block += 'Git 分支: ' + projectCtx.gitBranch + '\n';
      if (projectCtx.activeLanguage) block += '当前活动文件语言: ' + projectCtx.activeLanguage + '\n';
      if (projectCtx.openFiles.length) block += '已打开文件: ' + projectCtx.openFiles.join('、') + '\n';
      block += '文件结构（前 ' + projectCtx.tree.length + ' 项）:\n' + projectCtx.tree.slice(0, 200).join('\n') + '\n';
    }
    return block.trim();
  }

  // -------------------- 压缩策略 --------------------
  // 本地摘要：保留用户原话，助手仅取前两句并截断；可叠加历史摘要。
  function localCondense(turns, prevSummary) {
    const parts = [];
    if (prevSummary) parts.push('（此前摘要）' + prevSummary);
    for (const t of turns) {
      if (t.role === 'user') {
        parts.push('用户: ' + extractText(t.content).slice(0, 300));
      } else {
        const text = extractText(t.content);
        const sents = text.split(/(?<=[。！？\n])/).filter(s => s.trim());
        const head = sents.slice(0, 2).join('').slice(0, 300);
        parts.push('助手: ' + head + (text.length > 300 ? '…' : ''));
      }
    }
    return parts.join('\n');
  }

  // 模型摘要（可选）：用模型把旧对话压成一段中文摘要。
  async function modelSummarize(text, prevSummary) {
    if (!chatOnce) return localCondense([], prevSummary);
    try {
      const prompt = '请把以下对话历史压缩为一段简洁的中文摘要（保留关键问题、结论与待办），不超过 200 字：\n'
        + (prevSummary ? ('此前摘要：' + prevSummary + '\n') : '') + text;
      const resp = await chatOnce({
        model: settings().get('model', 'qwen3.5-122b'),
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2, max_tokens: 400, stream: false
      });
      const c = resp && resp.choices && resp.choices[0] && resp.choices[0].message;
      return (c && c.content ? c.content : prevSummary) || prevSummary || '';
    } catch (e) {
      L('模型压缩失败，回退本地压缩:', e && e.message);
      return localCondense([], prevSummary);
    }
  }

  /**
   * 对历史做截断 / 压缩。
   * @param {string} sessionId 会话隔离键
   * @param {Array} history 原始历史（含 role/content，content 可为字符串或数组）
   * @param {string} systemText 当前系统提示词文本（用于预算估算，不注入历史）
   * @param {object} opts { contextBlock, maxTokens, threshold, keepRecent, strategy }
   */
  async function compressHistory(sessionId, history, systemText, opts) {
    const contextBlock = opts.contextBlock || '';
    const maxTokens = Math.max(1000, opts.maxTokens || 120000);
    const threshold = Math.min(1, Math.max(0.1, opts.threshold || 0.85));
    const budget = Math.floor(maxTokens * threshold);
    const keepRecent = Math.max(1, opts.keepRecent || 16);
    const strategy = opts.strategy || 'summarize';

    const sysEstimate = estimateTokens(systemText) + estimateTokens(contextBlock);
    const totalTokens = (hist) => {
      let n = sysEstimate;
      for (const m of hist) n += 4 + estimateTokens(m.content);
      return n;
    };

    const hist = (history || []).map(m => ({
      role: m.role,
      content: (typeof m.content === 'string' || Array.isArray(m.content)) ? m.content : (m.content || '')
    }));

    const mem = loadMem();
    let summary = (mem[sessionId] && mem[sessionId].summary) || '';

    // 未超预算：原样返回（但若已有历史摘要，仍一并告知，保持连贯）
    if (totalTokens(hist) <= budget) {
      return { history: hist, summary: summary || null, compressed: !!summary };
    }

    // 超预算：保留最近 keepRecent 轮，更早的折叠成摘要
    const old = hist.slice(0, Math.max(0, hist.length - keepRecent));
    let kept = hist.slice(hist.length - keepRecent);
    // 仍超预算则继续向前压缩最近窗口
    while (totalTokens(kept) + estimateTokens(summary) > budget && kept.length > 1) {
      old.push(kept.shift());
    }

    const useModel = strategy === 'summarize' && settings().get('compressWithModel', false);
    if (old.length) {
      const oldText = old.map(m => (m.role === 'user' ? '用户: ' : '助手: ') + extractText(m.content)).join('\n');
      summary = useModel ? await modelSummarize(oldText, summary) : localCondense(old, summary);
    }

    mem[sessionId] = { summary, updatedAt: Date.now() };
    await saveMem(mem);
    return { history: kept, summary: summary || null, compressed: true };
  }

  // -------------------- 偏好学习 --------------------
  function learnPrefs(textLike) {
    const text = extractText(textLike);
    const prefs = loadPrefs();
    let changed = false;
    if (/(用中文|中文回答|说中文|请用中文|用国语)/.test(text)) { prefs.language = '中文'; changed = true; }
    if (/(用英文|English|in english|英语回答)/i.test(text)) { prefs.language = 'English'; changed = true; }
    if (/(简短|简洁|少一点|别啰嗦|精简|tl;dr|长话短说)/.test(text)) { prefs.verbosity = 'short'; changed = true; }
    if (/(详细|多写点|展开|带示例|step by step|分步)/i.test(text)) { prefs.verbosity = 'detailed'; changed = true; }
    if (/(只要代码|直接给代码|code only|别解释|不要解释)/i.test(text)) { prefs.codeOnly = true; changed = true; }
    else if (/(解释一下|讲讲|为什么|说说思路)/.test(text)) { prefs.codeOnly = false; changed = true; }
    const m = text.match(/我叫\s*([一-龥A-Za-z]{1,12})/);
    if (m) { prefs.name = m[1]; changed = true; }
    if (changed) savePrefs(prefs);
    return prefs;
  }

  function getPrefs() { return loadPrefs(); }

  // -------------------- 状态查询 / 清除 --------------------
  async function memoryStatus(sessionId) {
    const mem = loadMem();
    const s = mem[sessionId || 'default'];
    const summary = s ? s.summary : null;
    return { estTokens: estimateTokens(summary || ''), compressed: !!summary, summary, prefs: loadPrefs() };
  }

  async function clearSession(sessionId) {
    const mem = loadMem();
    delete mem[sessionId];
    await saveMem(mem);
  }

  async function clearAll() {
    await saveMem({});
    await savePrefs({});
  }

  return {
    learnPrefs,
    getPrefs,
    captureProjectContext,
    buildContextBlock,
    compressHistory,
    memoryStatus,
    clearSession,
    clearAll,
    estimateTokens
  };
}

module.exports = { createContextMemory, estimateTokens, extractText };

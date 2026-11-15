/* ============================================================
 * 千问校园版 · VS Code 侧边栏前端
 * 功能：流式聊天 + Markdown渲染 + 代码块复制 + 思考折叠
 *       + 多会话管理 + 附件(图片/文本) + 消息级操作
 *       + 编码智能体（工具调用可视化）
 * ============================================================ */
const vscode = acquireVsCodeApi();

/* ---- 全局状态 ---- */
const state = {
  sessions: {},        // id -> {id, title, messages:[], createdAt, updatedAt}
  order: [],           // 会话 id 顺序（最新在前）
  activeId: null,
  streaming: false,
  attachments: [],     // 待发送附件 [{type:'image'|'file', name, dataUrl|text, size}]
};

const LS_KEY = 'qwenExt.sessions.v1';
const $ = id => document.getElementById(id);

/* ---- 持久化 ---- */
function loadSessions() {
  try {
    const data = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
    state.sessions = data.sessions || {};
    state.order = data.order || [];
  } catch (e) { state.sessions = {}; state.order = []; }
  if (!state.order.length) newSession(true);
  else state.activeId = state.order[0];
}
function saveSessions() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ sessions: state.sessions, order: state.order }));
  } catch (e) {}
}

/* ============================================================
 * 增强提示词（系统提示词）
 * - 默认提示词由扩展宿主下发（extension.js 的 DEFAULT_PROMPTS），前端只负责展示与改写；
 * - 「对话」与「编码智能体」各存一份自定义内容，null 表示沿用内置默认；
 * - 同一份内容随每次请求发送，改完立刻生效，不需要重开会话。
 * ============================================================ */
const PROMPT_KEY = 'qwenExt.prompt.v1';
const promptState = {
  defaults: { chat: '', agent: '' },   // 内置默认（等宿主下发）
  custom: { chat: null, agent: null }, // 用户自定义；null = 用内置默认
  enhance: true                        // 是否随请求发送
};

// 当前模式：勾选「编码智能体」用 agent 提示词，否则用 chat 提示词
function promptMode() { return ($('agent') && $('agent').checked) ? 'agent' : 'chat'; }

function loadPrompt() {
  try {
    const d = JSON.parse(localStorage.getItem(PROMPT_KEY) || '{}');
    if (typeof d.enhance === 'boolean') promptState.enhance = d.enhance;
    if (d.custom && typeof d.custom === 'object') {
      promptState.custom = {
        chat: typeof d.custom.chat === 'string' ? d.custom.chat : null,
        agent: typeof d.custom.agent === 'string' ? d.custom.agent : null
      };
    }
  } catch (e) {}
}
function savePrompt() {
  try {
    localStorage.setItem(PROMPT_KEY, JSON.stringify({ enhance: promptState.enhance, custom: promptState.custom }));
  } catch (e) {}
}

// 当前模式下应显示/发送的提示词文本（自定义优先，其次内置默认）
function currentPromptText() {
  const mode = promptMode();
  const custom = promptState.custom[mode];
  if (typeof custom === 'string') return custom;
  return promptState.defaults[mode] || '';
}

// 真正随请求发送的系统提示词；关掉开关则返回空串（宿主据此不发 system 消息）
function effectivePrompt() {
  return promptState.enhance ? currentPromptText() : '';
}

// 把提示词同步到界面：文本框内容 + 开关状态 + 右侧状态说明
function syncPromptBox() {
  const box = $('systemPrompt');
  if (box) box.value = currentPromptText();
  const enhance = $('enhance');
  if (enhance) enhance.checked = promptState.enhance;
  updatePromptState();
}
function updatePromptState() {
  const el = $('promptState');
  if (!el) return;
  const mode = promptMode();
  const text = currentPromptText();
  if (!promptState.enhance) el.textContent = '已关闭';
  else if (!text) el.textContent = '空 · 不发送';
  else el.textContent = (promptState.custom[mode] != null ? '自定义' : '默认') + ' · ' + text.length + ' 字';
  el.className = 'pb-state' + (promptState.enhance && text ? '' : ' off');
}

/* ---- 会话管理 ---- */
function activeConv() { return state.sessions[state.activeId]; }
function newSession(silent) {
  const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  state.sessions[id] = { id, title: '新对话', messages: [], createdAt: Date.now(), updatedAt: Date.now() };
  state.order.unshift(id);
  state.activeId = id;
  saveSessions();
  renderSessionList();
  if (!silent) { renderMessages(); refreshEmpty(); }
}
function deleteSession(id) {
  if (!state.sessions[id]) return;
  delete state.sessions[id];
  state.order = state.order.filter(x => x !== id);
  if (state.activeId === id) state.activeId = state.order[0] || null;
  if (!state.activeId) newSession(true);
  saveSessions(); renderSessionList(); renderMessages(); refreshEmpty();
}
function renameSession(id, title) {
  const s = state.sessions[id]; if (!s) return;
  s.title = title || '新对话'; s.updatedAt = Date.now();
  saveSessions(); renderSessionList();
}
function ensureTitle(s) {
  if (s.title && s.title !== '新对话') return;
  const firstUser = s.messages.find(m => m.role === 'user');
  if (firstUser) {
    const t = (firstUser.parts ? userTextOf(firstUser) : firstUser.content || '').trim();
    s.title = (t.slice(0, 15) || '新对话') + (t.length > 15 ? '…' : '');
    saveSessions(); renderSessionList();
  }
}

/* ---- 会话列表渲染 ---- */
function renderSessionList() {
  const box = $('sessionList'); box.innerHTML = '';
  state.order.forEach(id => {
    const s = state.sessions[id]; if (!s) return;
    const chip = document.createElement('div');
    chip.className = 'session-chip' + (id === state.activeId ? ' active' : '');
    chip.textContent = s.title || '新对话'; chip.title = s.title;
    chip.onclick = () => { state.activeId = id; renderSessionList(); renderMessages(); refreshEmpty(); };
    const del = document.createElement('button'); del.className = 's-del'; del.type = 'button';
    del.title = '删除对话'; del.textContent = '×';
    del.onclick = (e) => { e.stopPropagation(); if (confirm('删除该对话？')) deleteSession(id); };
    chip.appendChild(del);
    box.appendChild(chip);
  });
}

/* ---- 工具 ---- */
function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function copyText(text, btn) {
  navigator.clipboard.writeText(text).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
  });
  if (btn) { const o = btn.textContent; btn.textContent = '已复制'; setTimeout(() => { btn.textContent = o; }, 1200); }
}

/* ---- Markdown 渲染（先转义后格式化）---- */
function renderMarkdown(src) {
  const codeBlocks = [];
  let text = String(src).replace(/```([\w-]*)\n?([\s\S]*?)(?:```|$)/g, (m, lang, code) => {
    codeBlocks.push({ lang: lang || '', code: code.replace(/\n+$/, '') });
    return '\u0000CB' + (codeBlocks.length - 1) + '\u0000';
  });
  text = escapeHtml(text);
  const inlines = [];
  text = text.replace(/`([^`\n]+)`/g, (m, c) => { inlines.push(c); return '\u0001I' + (inlines.length - 1) + '\u0001'; });
  const inline = s => s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const lines = text.split('\n');
  const out = []; let list = null; let para = [];
  const flushPara = () => { if (para.length) { out.push('<p>' + para.map(inline).join('<br>') + '</p>'); para = []; } };
  const flushList = () => {
    if (list) { out.push('<' + list.tag + '>' + list.items.map(i => '<li>' + inline(i) + '</li>').join('') + '</' + list.tag + '>'); list = null; }
  };
  for (const line of lines) {
    const t = line.trim();
    if (/^\u0000CB\d+\u0000$/.test(t)) { flushPara(); flushList(); out.push('\u0002CB' + t.slice(3, -1) + '\u0002'); continue; }
    let m;
    if ((m = line.match(/^(#{1,4})\s+(.*)/))) { flushPara(); flushList(); out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); continue; }
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) { flushPara(); flushList(); out.push('<hr>'); continue; }
    if ((m = line.match(/^>\s?(.*)/))) { flushPara(); flushList(); out.push('<blockquote>' + inline(m[1]) + '</blockquote>'); continue; }
    if ((m = line.match(/^\s*[-*+]\s+(.*)/))) { flushPara(); if (!list || list.tag !== 'ul') { flushList(); list = { tag: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = line.match(/^\s*\d+[.、]\s*(.*)/))) { flushPara(); if (!list || list.tag !== 'ol') { flushList(); list = { tag: 'ol', items: [] }; } list.items.push(m[1]); continue; }
    if (t === '') { flushPara(); flushList(); continue; }
    para.push(line);
  }
  flushPara(); flushList();
  return out.join('\n')
    .replace(/\u0002CB(\d+)\u0002/g, (m, i) => {
      const cb = codeBlocks[+i];
      return '<div class="codeblock"><div class="code-head"><span>' + escapeHtml(cb.lang || 'code') +
        '</span><button data-copy="' + encodeURIComponent(cb.code) + '">复制</button></div>' +
        '<pre><code>' + escapeHtml(cb.code) + '</code></pre></div>';
    })
    .replace(/\u0001I(\d+)\u0001/g, (m, i) => '<code class="inline">' + inlines[+i] + '</code>');
}

/* ---- 消息文本提取 ---- */
function userTextOf(msg) {
  if (msg.parts && msg.parts.length) {
    return msg.parts.filter(p => p.type === 'text' || p.type === 'file')
      .map(p => p.type === 'text' ? p.text : ('【文件 ' + p.name + '】\n' + p.text)).join('\n');
  }
  return msg.content || '';
}

/* ---- 消息构建 ---- */
function makeMsgEl(role) {
  const div = document.createElement('div'); div.className = 'msg ' + role;
  const av = document.createElement('div'); av.className = 'avatar'; av.textContent = role === 'user' ? '你' : '◆';
  const body = document.createElement('div'); body.className = 'body';
  const who = document.createElement('div'); who.className = 'who';
  who.innerHTML = '<span>' + (role === 'user' ? '我' : (role === 'error' ? '系统' : 'Qwen3.5')) + '</span>';
  const act = document.createElement('div'); act.className = 'mact';
  body.appendChild(who); body.appendChild(act);
  div.appendChild(av); div.appendChild(body);
  return { root: div, body, act };
}
function buildThinking(reasoning) {
  if (!reasoning || !reasoning.trim()) return null;
  const d = document.createElement('details'); d.className = 'thinking';
  const s = document.createElement('summary'); s.textContent = '思考过程 · ' + reasoning.length + ' 字';
  const b = document.createElement('div'); b.className = 'thinking-body'; b.textContent = reasoning;
  d.appendChild(s); d.appendChild(b);
  return d;
}
function buildMsgActions(msg, idx) {
  const wrap = document.createElement('div'); wrap.className = 'mact';
  if (msg.role === 'assistant') {
    const r = document.createElement('button'); r.className = 'mbtn'; r.textContent = '重新生成';
    r.onclick = () => regenerate(idx); wrap.appendChild(r);
  }
  if (msg.role === 'user') {
    const e = document.createElement('button'); e.className = 'mbtn'; e.textContent = '编辑';
    e.onclick = () => editMessage(idx); wrap.appendChild(e);
  }
  const c = document.createElement('button'); c.className = 'mbtn'; c.textContent = '复制';
  c.onclick = () => copyText(msg.content || userTextOf(msg), c); wrap.appendChild(c);
  const d = document.createElement('button'); d.className = 'mbtn'; d.textContent = '删除';
  d.onclick = () => deleteMessage(idx); wrap.appendChild(d);
  return wrap;
}

const messagesEl = $('messages');
let stick = true;
messagesEl.addEventListener('scroll', () => {
  stick = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 60;
});
function scrollDown() { if (stick) { messagesEl.scrollTop = messagesEl.scrollHeight; } }

/* ---- 消息渲染 ---- */
function addUserMsg(msg) {
  const { root, body } = makeMsgEl('user');
  const bubble = document.createElement('div'); bubble.className = 'bubble';
  bubble.innerHTML = '<div class="md">' + renderMarkdown(userTextOf(msg)) + '</div>';
  if (msg.parts) {
    const imgs = msg.parts.filter(p => p.type === 'image');
    const files = msg.parts.filter(p => p.type === 'file');
    if (imgs.length) {
      const box = document.createElement('div'); box.className = 'imgs';
      imgs.forEach(p => { const im = document.createElement('img'); im.src = p.dataUrl; im.onclick = () => openLightbox(p.dataUrl); box.appendChild(im); });
      bubble.appendChild(box);
    }
    if (files.length) {
      const box = document.createElement('div'); box.className = 'files';
      files.forEach(p => { const f = document.createElement('span'); f.className = 'filechip'; f.textContent = '📄 ' + p.name; box.appendChild(f); });
      bubble.appendChild(box);
    }
  }
  body.appendChild(bubble);
  root.querySelector('.who').appendChild(buildMsgActions(msg, msg._idx));
  messagesEl.appendChild(root);
}

function renderMessages() {
  messagesEl.innerHTML = '';
  const c = activeConv(); if (!c) return;
  c.messages.forEach((m, idx) => {
    m._idx = idx;
    if (m.role === 'user') { addUserMsg(m); return; }
    const { root, body } = makeMsgEl('assistant');
    const think = buildThinking(m.reasoning || '');
    if (think) root.appendChild(think);
    const bubble = document.createElement('div'); bubble.className = 'bubble';
    bubble.innerHTML = '<div class="md">' + renderMarkdown(m.content || '') + '</div>';
    body.appendChild(bubble);
    root.querySelector('.who').appendChild(buildMsgActions(m, idx));
    messagesEl.appendChild(root);
  });
  scrollDown();
}

/* ---- 空状态 ---- */
function showEmpty() {
  const d = document.createElement('div'); d.className = 'empty';
  d.innerHTML = '<div class="logo">◆</div><p>你好，我是 Qwen3.5-122B</p>';
  const chips = document.createElement('div'); chips.className = 'chips';
  ['帮我看看这段代码有什么问题', '用新生能听懂的话解释一下什么是 API', '帮我把这段话改写得更有条理', '总结一下上传的文件内容']
    .forEach(txt => {
      const c = document.createElement('button'); c.className = 'chip'; c.textContent = txt;
      c.onclick = () => { $('input').value = txt; $('input').focus(); }; chips.appendChild(c);
    });
  d.appendChild(chips); messagesEl.appendChild(d);
}
function refreshEmpty() {
  const has = messagesEl.querySelector('.empty');
  const c = activeConv();
  if (c && !c.messages.length && !state.streaming && !has) showEmpty();
  if ((!c || c.messages.length > 0) && has) has.remove();
}

/* ---- 附件处理 ---- */
function addAttachmentFromFile(file) {
  const isImage = file.type.startsWith('image/');
  const reader = new FileReader();
  reader.onload = () => {
    if (isImage) {
      downscaleImage(reader.result, 1280).then(dataUrl => {
        state.attachments.push({ type: 'image', name: file.name, dataUrl, size: file.size });
        renderAttachBar();
      });
    } else {
      state.attachments.push({ type: 'file', name: file.name, text: reader.result, size: file.size });
      renderAttachBar();
    }
  };
  if (isImage) reader.readAsDataURL(file);
  else reader.readAsText(file);
}
function downscaleImage(dataUrl, max) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      let w = img.width, h = img.height;
      if (w <= max && h <= max) { resolve(dataUrl); return; }
      const scale = max / Math.max(w, h); w = Math.round(w * scale); h = Math.round(h * scale);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(cv.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
function removeAttachment(i) { state.attachments.splice(i, 1); renderAttachBar(); }
function renderAttachBar() {
  const bar = $('attachBar'); bar.innerHTML = '';
  if (!state.attachments.length) { bar.classList.remove('show'); return; }
  bar.classList.add('show');
  state.attachments.forEach((a, i) => {
    const el = document.createElement('div'); el.className = 'att';
    if (a.type === 'image') { const im = document.createElement('img'); im.src = a.dataUrl; el.appendChild(im); }
    const nm = document.createElement('span'); nm.className = 'nm';
    nm.textContent = (a.type === 'image' ? '🖼 ' : '📄 ') + a.name; el.appendChild(nm);
    const rm = document.createElement('button'); rm.className = 'rm'; rm.textContent = '✕';
    rm.onclick = () => removeAttachment(i); el.appendChild(rm);
    bar.appendChild(el);
  });
}

/* ---- 图片大图预览 ---- */
function openLightbox(src) { $('lightboxImg').src = src; $('lightbox').classList.add('show'); }
$('lightbox').onclick = () => $('lightbox').classList.remove('show');

/* ---- 发送消息 ---- */
function send() {
  if (state.streaming) return;
  const text = $('input').value.trim();
  if (!text && !state.attachments.length) return;
  const c = activeConv();
  if (!c) { newSession(false); return; }

  // 构造用户消息
  let userMsg;
  if (state.attachments.length) {
    const parts = [];
    if (text) parts.push({ type: 'text', text });
    state.attachments.forEach(a => parts.push(a.type === 'image'
      ? { type: 'image', name: a.name, dataUrl: a.dataUrl }
      : { type: 'file', name: a.name, text: a.text }));
    userMsg = { role: 'user', parts };
  } else {
    userMsg = { role: 'user', content: text };
  }
  c.messages.push(userMsg);
  ensureTitle(c);
  saveSessions(); refreshEmpty(); addUserMsg(userMsg);
  $('input').value = ''; state.attachments = []; renderAttachBar(); scrollDown();

  state.streaming = true;
  $('sendBtn').style.display = 'none';
  $('stopBtn').style.display = 'block';
  $('input').focus();
  showWorking(true, '正在连接模型…', 0, 0);

  // 判断是否编码智能体模式
  if ($('agent') && $('agent').checked) {
    sendAgent(c);
  } else {
    sendStreaming(c);
  }
}

/* ---- 普通流式发送 ---- */
function sendStreaming(c) {
  const temp = parseFloat($('temp').value) || 0.7;
  const thinking = $('thinking') ? $('thinking').checked : true;
  vscode.postMessage({
    type: 'send',
    sessionId: state.activeId,
    history: getApiHistory(c),
    text: getLastContent(c),
    temperature: temp,
    thinking: thinking,
    maxTokens: parseInt($('maxTokens') ? $('maxTokens').value : 2048) || 2048,
    systemPrompt: effectivePrompt(),
    confirmWrite: $('confirmWrite') ? $('confirmWrite').checked : false,
    incremental: $('incremental') ? $('incremental').checked : true,
    agent: false
  });
  startStreamingUI();
}

/* ---- 编码智能体发送 ---- */
function sendAgent(c) {
  const temp = parseFloat($('temp').value) || 0.7;
  const thinking = $('thinking') ? $('thinking').checked : true;
  vscode.postMessage({
    type: 'send',
    sessionId: state.activeId,
    history: getApiHistory(c),
    text: getLastContent(c),
    temperature: temp,
    thinking: thinking,
    maxTokens: parseInt($('maxTokens') ? $('maxTokens').value : 4096) || 4096,
    systemPrompt: effectivePrompt(),
    confirmWrite: $('confirmWrite') ? $('confirmWrite').checked : false,
    incremental: $('incremental') ? $('incremental').checked : true,
    agent: true
  });
  startStreamingUI();
}

function lastUserText(c) {
  const last = c.messages[c.messages.length - 1];
  return last ? userTextOf(last) : '';
}
/* ---- 构造 API 兼容的消息内容 ---- */
function toApiContent(msg) {
  if (msg.role === 'assistant') return msg.content || '';
  if (msg.role === 'user') {
    if (msg.parts && msg.parts.length) {
      const hasNonText = msg.parts.some(p => p.type !== 'text');
      if (!hasNonText) return msg.parts.map(p => p.text || '').join('\n');
      return msg.parts.map(p => {
        if (p.type === 'text') return { type: 'text', text: p.text };
        if (p.type === 'image') return { type: 'image_url', image_url: { url: p.dataUrl } };
        if (p.type === 'file') return { type: 'text', text: '【文件 ' + p.name + '】\n' + p.text };
        return { type: 'text', text: '' };
      });
    }
    return msg.content || '';
  }
  return msg.content || '';
}

function getApiHistory(c) {
  return c.messages.slice(0, -1).map(m => {
    const out = { role: m.role };
    out.content = toApiContent(m);
    return out;
  });
}

function getLastContent(c) {
  // 返回最后一条用户消息的 content，纯文字为字符串，有附件则为多模态数组
  const last = c.messages[c.messages.length - 1];
  if (!last) return '';
  if (last.parts) {
    const parts = last.parts.map(p => {
      if (p.type === 'text') return { type: 'text', text: p.text };
      if (p.type === 'image') return { type: 'image_url', image_url: { url: p.dataUrl } };
      if (p.type === 'file') return { type: 'text', text: '【文件 ' + p.name + '】\n' + p.text };
      return { type: 'text', text: '' };
    });
    // 只有纯文本 parts → 合并成字符串
    if (parts.every(p => p.type === 'text')) return parts.map(p => p.text).join('\n');
    return parts;
  }
  return last.content || '';
}

/* ---- 流式 UI 处理 ---- */
let streamRoot, streamBody, streamBubble, streamThinkDetails, streamThinkBody, streamReasoning, streamContent;
function startStreamingUI() {
  const { root, body } = makeMsgEl('assistant'); root.classList.add('streaming');
  streamRoot = root; streamBody = body; streamThinkDetails = null; streamThinkBody = null;
  streamReasoning = ''; streamContent = '';
  streamBubble = document.createElement('div'); streamBubble.className = 'bubble';
  body.appendChild(streamBubble);
  root.querySelector('.who').appendChild(document.createDocumentFragment());
  messagesEl.appendChild(root); scrollDown();
}
function ensureThinkBox() {
  if (streamThinkDetails) return;
  streamThinkDetails = document.createElement('details'); streamThinkDetails.className = 'thinking';
  const s = document.createElement('summary'); s.textContent = '思考过程…';
  streamThinkBody = document.createElement('div'); streamThinkBody.className = 'thinking-body';
  streamThinkDetails.appendChild(s); streamThinkDetails.appendChild(streamThinkBody);
  streamBody.insertBefore(streamThinkDetails, streamBubble);
}
/* ---- 流式渲染合并（运行表现） ----
 * 原先每个 delta 都全量重建 Markdown DOM，长回答时重排开销随字数增长。
 * 改为同一动画帧内只重绘一次；结束时 finishStream 会同步强制重绘最终内容，
 * 且 streamBubble 置空后 pending 帧直接返回，不会覆盖或丢失输出。 */
let streamPaintQueued = false;
function paintStream() {
  if (!streamBubble) return;
  streamBubble.innerHTML = '<div class="md">' + renderMarkdown(streamContent) + '</div>';
  scrollDown();
}
function queueStreamPaint() {
  if (streamPaintQueued) return;
  streamPaintQueued = true;
  requestAnimationFrame(() => { streamPaintQueued = false; paintStream(); });
}
function appendStream(kind, text) {
  if (kind === 'reasoning') {
    streamReasoning += text; ensureThinkBox(); streamThinkBody.textContent = streamReasoning;
    streamThinkDetails.querySelector('summary').textContent = '思考过程 · ' + streamReasoning.length + ' 字';
    scrollDown();
    return;
  }
  streamContent += text;
  queueStreamPaint();
}
function finishStream() {
  state.streaming = false;
  if (streamRoot) streamRoot.classList.remove('streaming');
  $('sendBtn').style.display = 'block';
  $('stopBtn').style.display = 'none';
  if (streamContent || streamReasoning) {
    streamBubble.innerHTML = '<div class="md">' + renderMarkdown(streamContent) + '</div>';
    const c = activeConv();
    const msgObj = { role: 'assistant', content: streamContent || '（无内容）', reasoning: streamReasoning || '' };
    c.messages.push(msgObj);
    msgObj._idx = c.messages.length - 1;
    streamRoot.querySelector('.who').appendChild(buildMsgActions(msgObj, msgObj._idx));
    saveSessions();
  } else if (streamRoot) {
    streamRoot.remove();
  }
  streamRoot = null; streamBody = null; streamBubble = null;
  streamThinkDetails = null; streamThinkBody = null;
  refreshEmpty(); scrollDown();
}
function addStreamError(text) {
  state.streaming = false;
  if (streamRoot) streamRoot.classList.remove('streaming');
  $('sendBtn').style.display = 'block';
  $('stopBtn').style.display = 'none';
  const msgObj = { role: 'assistant', content: '请求失败：' + text, reasoning: '' };
  const c = activeConv(); if (c) { c.messages.push(msgObj); msgObj._idx = c.messages.length - 1; }
  if (streamRoot) { streamBubble.innerHTML = '<div class="md"><p class="err-text">请求失败：' + escapeHtml(text) + '</p></div>'; }
  streamRoot = null; streamBody = null; streamBubble = null;
  streamThinkDetails = null; streamThinkBody = null;
  saveSessions(); refreshEmpty(); scrollDown();
}

/* ---- 重新生成 ---- */
function regenerate(assistantIdx) {
  const c = activeConv();
  if (state.streaming) return;
  if (c.messages[assistantIdx] && c.messages[assistantIdx].role === 'assistant') {
    c.messages = c.messages.slice(0, assistantIdx);
    saveSessions(); renderMessages(); refreshEmpty();
    state.streaming = true;
    $('sendBtn').style.display = 'none'; $('stopBtn').style.display = 'block';
    startStreamingUI();
    const lastText = lastUserText(c);
    if ($('agent') && $('agent').checked) {
      vscode.postMessage({
        type: 'send', sessionId: state.activeId, history: getApiHistory(c), text: getLastContent(c),
        temperature: parseFloat($('temp').value) || 0.7,
        thinking: $('thinking') ? $('thinking').checked : true,
        maxTokens: parseInt($('maxTokens') ? $('maxTokens').value : 4096) || 4096,
        systemPrompt: effectivePrompt(),
        agent: true
      });
    } else {
      vscode.postMessage({
        type: 'send', sessionId: state.activeId, history: getApiHistory(c), text: getLastContent(c),
        temperature: parseFloat($('temp').value) || 0.7,
        thinking: $('thinking') ? $('thinking').checked : true,
        maxTokens: parseInt($('maxTokens') ? $('maxTokens').value : 2048) || 2048,
        systemPrompt: effectivePrompt(),
        agent: false
      });
    }
  }
}

/* ---- 编辑用户消息 ---- */
function editMessage(idx) {
  const c = activeConv(); const m = c.messages[idx];
  if (!m || m.role !== 'user' || state.streaming) return;
  const cur = userTextOf(m);
  const nv = prompt('编辑并重新发送：', cur);
  if (nv === null) return;
  c.messages = c.messages.slice(0, idx);
  c.messages.push({ role: 'user', content: nv });
  ensureTitle(c); saveSessions(); renderMessages(); refreshEmpty();
  state.streaming = true;
  $('sendBtn').style.display = 'none'; $('stopBtn').style.display = 'block';
  startStreamingUI();
  if ($('agent') && $('agent').checked) {
      vscode.postMessage({
        type: 'send', sessionId: state.activeId, history: getApiHistory(c), text: nv,
        temperature: parseFloat($('temp').value) || 0.7,
        thinking: $('thinking') ? $('thinking').checked : true,
        maxTokens: parseInt($('maxTokens') ? $('maxTokens').value : 4096) || 4096,
        systemPrompt: effectivePrompt(),
        agent: true
      });
  } else {
      vscode.postMessage({
        type: 'send', sessionId: state.activeId, history: getApiHistory(c), text: nv,
        temperature: parseFloat($('temp').value) || 0.7,
        thinking: $('thinking') ? $('thinking').checked : true,
        maxTokens: parseInt($('maxTokens') ? $('maxTokens').value : 2048) || 2048,
        systemPrompt: effectivePrompt(),
        agent: false
      });
  }
}

/* ---- 删除消息 ---- */
function deleteMessage(idx) {
  const c = activeConv();
  if (state.streaming) return;
  c.messages.splice(idx, 1); saveSessions(); renderMessages(); refreshEmpty();
}

/* ---- 导出对话 ---- */
function exportConversation() {
  const c = activeConv(); if (!c || !c.messages.length) return;
  let md = '# ' + c.title + '\n\n> 模型：qwen3.5-122b · ' + new Date().toLocaleString() + '\n\n';
  c.messages.forEach(m => {
    if (m.role === 'user') md += '## 我\n\n' + userTextOf(m) + '\n\n';
    else { if (m.reasoning) md += '**思考过程：**\n\n' + m.reasoning + '\n\n'; md += '## Qwen3.5\n\n' + (m.content || '') + '\n\n'; }
  });
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = (c.title || 'qwen对话').replace(/[\\/:*?"<>|]/g, '_') + '.md';
  a.click(); URL.revokeObjectURL(a.href);
}

/* ---- 协作模式 UI：任务态 / 加载 / 追问 / 确认 / 改动摘要 / 轻提示 ----
 * 纯增量：只消费宿主新增的消息类型，不改变既有流式聊天的渲染链路。
 * 颜色沿用 --qw-* 语义令牌与 VS Code 主题变量，明暗主题自动适配。 */
function showWorking(on, text, step, total) {
  const box = $('working'); if (!box) return;
  box.hidden = !on;
  if (!on) return;
  if (text) $('workingText').textContent = text;
  const bar = $('workingBar');
  if (bar) bar.style.width = (total ? Math.max(6, Math.round(step / total * 100)) : 12) + '%';
}
function showTask(m) {
  const bar = $('taskBar'); if (!bar) return;
  if (m.state === 'running') {
    bar.hidden = false;
    if (m.goal) $('taskGoal').textContent = m.goal;
    $('taskStep').textContent = '第 ' + (m.step || 0) + ' / ' + (m.total || 0) + ' 步';
    bar.dataset.state = 'running';
  } else if (m.state === 'error') {
    $('taskStep').textContent = '已中断'; bar.dataset.state = 'error';
  } else {
    $('taskStep').textContent = '已完成'; bar.dataset.state = 'done';
  }
}
function addCard(cls, html) {
  const div = document.createElement('div');
  div.className = cls; div.innerHTML = html;
  messagesEl.appendChild(div); scrollDown();
  return div;
}
function renderQuestion(text) {
  return addCard('ask-card',
    '<div class="ask-head">❓ 需要你补充信息</div>' +
    '<div class="ask-body">' + escapeHtml(text || '请补充需求细节') + '</div>' +
    '<div class="ask-hint">在下方输入框补充说明后发送即可；本轮不会改动任何文件。</div>');
}
function renderConfirm(m) {
  const host = $('confirmHost'); if (!host) return;
  host.innerHTML = '';
  const card = document.createElement('div');
  card.className = 'confirm-card';
  card.innerHTML =
    '<div class="cf-head">✋ ' + escapeHtml(m.title || '即将写入文件') + '</div>' +
    '<div class="cf-body">' + escapeHtml(m.detail || '') + '</div>' +
    '<div class="cf-actions">' +
      '<button class="cf-btn primary" data-cf="ok">允许写入</button>' +
      '<button class="cf-btn" data-cf="no">取消</button>' +
    '</div>';
  card.addEventListener('click', e => {
    const b = e.target.closest('button[data-cf]'); if (!b) return;
    const ok = b.dataset.cf === 'ok';
    host.innerHTML = '';
    vscode.postMessage({ type: 'confirmResult', ok });
    addCard('toast info', escapeHtml(ok ? '已允许写入。' : '已取消，本次未改动文件。'));
  });
  host.appendChild(card); scrollDown();
}
function renderDiff(s) {
  if (!s) return;
  const delta = s.afterLines - s.beforeLines;
  addCard('diff-card',
    '<div class="df-head">📝 改动摘要 · ' + escapeHtml(s.path) + '</div>' +
    '<div class="df-body"><span>' + s.beforeLines + ' 行 → ' + s.afterLines + ' 行</span>' +
      '<span class="' + (delta < 0 ? 'df-minus' : 'df-plus') + '">' + (delta >= 0 ? '+' : '') + delta + ' 行</span>' +
      '<span>' + s.afterChars + ' 字符 · 已回读校验</span></div>');
}
function showToast(text, level) {
  const t = addCard('toast ' + (level || 'info'), escapeHtml(text || ''));
  setTimeout(() => t.classList.add('fade'), 2600);
  setTimeout(() => { if (t.parentNode) t.parentNode.removeChild(t); }, 3200);
}
function renderToolCard(m) {
  const cls = m.status === 'error' ? 'err' : (m.status === 'skip' ? 'skip' : 'ok');
  const icon = m.status === 'error' ? '❌' : (m.status === 'skip' ? '⏸' : '🔧');
  const label = m.status === 'error' ? '工具失败：' + (m.kind || '执行失败')
              : (m.status === 'skip' ? '已跳过：' : '工具：');
  return addCard('tool ' + cls,
    '<div class="t-head">' + icon + ' ' + escapeHtml(label) + ' ' + escapeHtml(m.name || '') +
      (m.args && m.args.path ? '  ' + escapeHtml(m.args.path) : '') + '</div>' +
    (m.result ? '<div class="t-body">' + escapeHtml(m.result) + '</div>' : ''));
}

/* ---- 接收 postMessage ---- */
window.addEventListener('message', e => {
  const m = e.data;
  try {
    if (m.type === 'status') {
      const st = $('status'); st.textContent = m.ok ? '● 已连接' : '○ ' + (m.msg || '未连接');
      st.className = m.ok ? 'ok' : 'bad';
      const tip = $('offlineTip'); if (tip) tip.hidden = !!m.ok;
    } else if (m.type === 'prompts') {
      // 宿主下发内置提示词：更新默认值并刷新面板（自定义内容仍以本地为准）
      promptState.defaults = {
        chat: (m.defaults && m.defaults.chat) || '',
        agent: (m.defaults && m.defaults.agent) || ''
      };
      syncPromptBox();
    } else if (m.type === 'delta') {
      appendStream(m.kind, m.text);
    } else if (m.type === 'done') {
      showWorking(false); finishStream();
    } else if (m.type === 'error') {
      showWorking(false); addStreamError(m.text);
    } else if (m.type === 'memory') {
      const el = $('memInfo');
      if (el) {
        const kb = m.estTokens ? (m.estTokens >= 1000 ? Math.round(m.estTokens / 1000) + 'k' : m.estTokens) : '—';
        let txt = '记忆: ' + kb + ' tokens';
        if (m.compressed) txt += ' · 已压缩';
        if (m.prefs && m.prefs.name) txt += ' · ' + m.prefs.name;
        el.textContent = txt;
      }
    } else if (m.type === 'tool') {
      renderToolCard(m);
    } else if (m.type === 'task') {
      showTask(m);
    } else if (m.type === 'progress') {
      showWorking(true, m.text, m.step, m.total);
    } else if (m.type === 'question') {
      showWorking(false); renderQuestion(m.text);
    } else if (m.type === 'confirm') {
      renderConfirm(m);
    } else if (m.type === 'diff') {
      renderDiff(m.summary);
    } else if (m.type === 'toast') {
      showToast(m.text, m.level);
    }
  } catch (err) {
    const st = $('status'); if (st) { st.textContent = '○ 前端异常'; st.className = 'bad'; }
  }
});

/* ---- 事件绑定 ---- */
$('sendBtn').onclick = send;
$('stopBtn').onclick = () => vscode.postMessage({ type: 'stop' });
$('input').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
});
$('newSession').onclick = () => newSession(false);
$('startProxy').onclick = () => vscode.postMessage({ type: 'startProxy' });
$('clearMem').onclick = () => vscode.postMessage({ type: 'clearMemory', sessionId: state.activeId });
$('undoBtn').onclick = () => vscode.postMessage({ type: 'undo' });

/* ---- 增强提示词：开关 / 编辑 / 恢复默认 / 模式切换 ---- */
$('enhance').onchange = () => {
  promptState.enhance = $('enhance').checked;
  savePrompt(); updatePromptState();
};
$('systemPrompt').addEventListener('input', () => {
  // 记成当前模式的自定义内容；清空表示「本模式不发送 system 提示词」
  promptState.custom[promptMode()] = $('systemPrompt').value;
  savePrompt(); updatePromptState();
});
$('resetPrompt').onclick = () => {
  promptState.custom[promptMode()] = null;
  savePrompt(); syncPromptBox();
};
// 切换「编码智能体」时换成该模式对应的提示词（两套分开保存）
$('agent').addEventListener('change', () => syncPromptBox());
$('attachBtn').onclick = () => $('fileInput').click();
$('fileInput').onchange = (e) => { [...e.target.files].forEach(addAttachmentFromFile); e.target.value = ''; };

const composer = $('composer');
composer.addEventListener('dragover', e => { e.preventDefault(); composer.style.outline = '1px dashed var(--vscode-textLink-foreground)'; });
composer.addEventListener('dragleave', () => { composer.style.outline = ''; });
composer.addEventListener('drop', e => {
  e.preventDefault(); composer.style.outline = '';
  [...(e.dataTransfer.files || [])].forEach(addAttachmentFromFile);
});
$('input').addEventListener('paste', e => {
  [...(e.clipboardData.files || [])].forEach(f => { if (f.type.startsWith('image/')) addAttachmentFromFile(f); });
});

// 代码块复制按钮
messagesEl.addEventListener('click', e => {
  const btn = e.target.closest('button[data-copy]');
  if (btn) copyText(decodeURIComponent(btn.dataset.copy), btn);
});

/* ---- 启动 ---- */
loadSessions();
loadPrompt();
renderSessionList();
renderMessages();
refreshEmpty();
syncPromptBox();
// 告知扩展宿主已就绪，请其下发内置提示词（避免 postMessage 时序丢失）
vscode.postMessage({ type: 'ready' });
// 拉取当前会话的记忆状态（偏好 / 压缩情况）用于展示
vscode.postMessage({ type: 'loadMemory', sessionId: state.activeId });
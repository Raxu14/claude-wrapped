#!/usr/bin/env node
// Claude Wrapped: reads local Claude Code and Codex logs, computes statistics
// and writes a "Wrapped"-style HTML page. Nothing is sent over the internet.
//
// Usage: node wrapped.js [output.html] [--lang=xx] [--no-open]
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const readline = require('readline');
const { exec } = require('child_process');

const HOME = os.homedir();
const CLAUDE_DIR = path.join(HOME, '.claude', 'projects');
const CODEX_DIR = path.join(HOME, '.codex');
const ARGS = process.argv.slice(2);
const OUT = path.resolve(ARGS.find((a) => !a.startsWith('--')) || 'claude-wrapped.html');
const IDLE_GAP = 30 * 60 * 1000; // gaps longer than 30 min do not count as active time

// Language: --lang=xx, then LC_ALL / LANG, then the system locale. English is the fallback.
function detectLang() {
  const flag = ARGS.find((a) => a.startsWith('--lang='));
  const cands = [flag && flag.slice(7), process.env.LC_ALL, process.env.LC_MESSAGES, process.env.LANG];
  try { cands.push(Intl.DateTimeFormat().resolvedOptions().locale); } catch {}
  for (const c of cands) {
    if (!c || /^(C|POSIX)(.|$)/i.test(c)) continue;
    const tag = c.split('.')[0].replace('_', '-');
    if (/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/i.test(tag)) return tag;
  }
  return 'en';
}
const LANG = detectLang();
const PL = LANG.toLowerCase().startsWith('pl');
const msg = (en, pl) => (PL ? pl : en);
const NO_PROJECT = ''; // language-neutral sentinels, the page translates them
const UNKNOWN = '?';

function walk(dir, test, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, test, out);
    else if (test(e.name)) out.push(p);
  }
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function projectName(cwd) {
  if (!cwd) return UNKNOWN;
  if (/scratch-workspaces|[\\/]Temp[\\/]/i.test(cwd)) return NO_PROJECT;
  return path.basename(cwd.replace(/[\\/]+$/, '')) || cwd;
}

function prettyTool(name) {
  if (name.startsWith('mcp__')) {
    const parts = name.split('__');
    const server = parts[1] || 'mcp';
    if (/^[0-9a-f-]{20,}$/.test(server)) return 'MCP: ' + (parts[2] || 'tool');
    return 'MCP: ' + server.replace(/^ccd_/, '').replace(/_/g, ' ');
  }
  return name;
}

async function readClaude() {
  const files = walk(CLAUDE_DIR, (n) => n.endsWith('.jsonl'));
  const seenMsg = new Set();
  const sessions = new Map();
  const titles = new Map();
  const cost = new Map();
  const events = []; // activity timestamps
  const models = {};
  const tools = {};
  const projects = {};
  let tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let prompts = 0, linesAdded = 0, linesRemoved = 0;

  const sess = (id, cwd) => {
    if (!sessions.has(id)) sessions.set(id, { id, project: projectName(cwd), times: [], tokens: 0, prompts: 0 });
    const s = sessions.get(id);
    if (cwd && s.project === UNKNOWN) s.project = projectName(cwd);
    return s;
  };

  for (const file of files) {
    const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
    for await (const line of rl) {
      const interesting = line.includes('"type":"assistant"') || line.includes('"type":"user"') ||
        line.includes('"custom-title"') || line.includes('"cost-state"');
      if (!interesting) continue;
      let o;
      try { o = JSON.parse(line); } catch { continue; }

      if (o.type === 'custom-title' && o.customTitle) { titles.set(o.sessionId, o.customTitle); continue; }
      if (o.type === 'cost-state') {
        const prev = cost.get(o.sessionId) || { usd: 0, add: 0, rem: 0 };
        cost.set(o.sessionId, {
          usd: Math.max(prev.usd, o.totalCostUSD || 0),
          add: Math.max(prev.add, o.totalLinesAdded || 0),
          rem: Math.max(prev.rem, o.totalLinesRemoved || 0),
        });
        continue;
      }
      if (!o.sessionId || !o.timestamp) continue;
      const t = Date.parse(o.timestamp);
      if (!t) continue;

      if (o.type === 'assistant' && o.message) {
        const m = o.message;
        const key = m.id || o.uuid;
        if (seenMsg.has(key)) {
          // another chunk of the same reply: only count its tools
        } else {
          seenMsg.add(key);
          const u = m.usage || {};
          const total = (u.input_tokens || 0) + (u.output_tokens || 0) +
            (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
          if (!total || m.model === '<synthetic>') continue;
          tokens.input += u.input_tokens || 0;
          tokens.output += u.output_tokens || 0;
          tokens.cacheRead += u.cache_read_input_tokens || 0;
          tokens.cacheWrite += u.cache_creation_input_tokens || 0;
          const model = (m.model || 'other').replace(/^claude-/, '');
          models[model] = (models[model] || 0) + total;
          const s = sess(o.sessionId, o.cwd);
          s.tokens += total;
          s.times.push(t);
          events.push({ t, tokens: total });
          projects[s.project] = projects[s.project] || { tokens: 0, sessions: new Set() };
          projects[s.project].tokens += total;
          projects[s.project].sessions.add(o.sessionId);
        }
        for (const c of (Array.isArray(m.content) ? m.content : [])) {
          if (c.type === 'tool_use' && c.name && c.id && !seenMsg.has(c.id) && !/^mcp__ccd_|^Tool(Search)?$/.test(c.name)) {
            seenMsg.add(c.id);
            const n = prettyTool(c.name);
            tools[n] = (tools[n] || 0) + 1;
          }
        }
      } else if (o.type === 'user' && !o.isMeta && !o.isSidechain && o.message) {
        const c = o.message.content;
        const isToolResult = Array.isArray(c) && c.some((x) => x.type === 'tool_result');
        if (isToolResult) continue;
        const text = typeof c === 'string' ? c : (Array.isArray(c) ? c.filter((x) => x.type === 'text').map((x) => x.text).join('\n') : '');
        const stripped = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
        if (!stripped || stripped.startsWith('<local-command') || stripped.startsWith('Caveat:')) continue;
        prompts++;
        const s = sess(o.sessionId, o.cwd);
        s.prompts++;
        s.times.push(t);
        events.push({ t, tokens: 0, prompt: true });
      }
    }
  }

  let usd = 0;
  for (const c of cost.values()) { usd += c.usd; linesAdded += c.add; linesRemoved += c.rem; }

  const sessionList = [...sessions.values()].filter((s) => s.times.length).map((s) => {
    s.times.sort((a, b) => a - b);
    let active = 0;
    for (let i = 1; i < s.times.length; i++) {
      const g = s.times[i] - s.times[i - 1];
      if (g < IDLE_GAP) active += g;
    }
    return {
      title: titles.get(s.id) || null,
      project: s.project,
      start: s.times[0],
      activeMs: active,
      tokens: s.tokens,
      prompts: s.prompts,
    };
  });

  return {
    files: files.length, tokens, usd, linesAdded, linesRemoved, prompts, events, models, tools,
    projects: Object.entries(projects).map(([name, p]) => ({ name, tokens: p.tokens, sessions: p.sessions.size })),
    sessions: sessionList,
  };
}

function readCodex() {
  const res = { sessions: 0, tokens: 0, decoded: 0, titles: [], days: [] };
  try {
    const idx = fs.readFileSync(path.join(CODEX_DIR, 'session_index.jsonl'), 'utf8').split('\n').filter(Boolean);
    for (const l of idx) {
      try {
        const o = JSON.parse(l);
        res.titles.push(o.thread_name);
        if (o.updated_at) res.days.push(dayKey(new Date(o.updated_at)));
      } catch {}
    }
  } catch {}
  const files = walk(path.join(CODEX_DIR, 'sessions'), (n) => /\.jsonl(\.zst)?$/.test(n));
  res.sessions = Math.max(files.length, res.titles.length);
  for (const f of files) {
    let text = null;
    try {
      if (f.endsWith('.zst')) {
        if (typeof zlib.zstdDecompressSync === 'function') text = zlib.zstdDecompressSync(fs.readFileSync(f)).toString('utf8');
      } else text = fs.readFileSync(f, 'utf8');
    } catch {}
    if (!text) continue;
    res.decoded++;
    let last = 0;
    for (const l of text.split('\n')) {
      if (!l.includes('token_count')) continue;
      try {
        const o = JSON.parse(l);
        const info = (o.payload && o.payload.info) || o.info;
        const tot = info && info.total_token_usage && info.total_token_usage.total_tokens;
        if (tot) last = Math.max(last, tot);
      } catch {}
    }
    res.tokens += last;
  }
  return res;
}

function buildStats(c, codex) {
  const hours = Array(24).fill(0);
  const weekdays = Array(7).fill(0); // 0 = Monday
  const daily = {};
  for (const e of c.events) {
    const d = new Date(e.t);
    const w = e.tokens || 1000; // a prompt weighs like a small reply
    hours[d.getHours()] += w;
    weekdays[(d.getDay() + 6) % 7] += w;
    const k = dayKey(d);
    daily[k] = daily[k] || { tokens: 0, prompts: 0 };
    daily[k].tokens += e.tokens;
    if (e.prompt) daily[k].prompts++;
  }
  const days = Object.keys(daily).sort();
  // longest streak of consecutive days
  let best = 0, cur = 0, prev = null, bestEnd = null;
  for (const k of days) {
    const d = new Date(k + 'T12:00:00');
    cur = prev && (d - prev) / 864e5 < 1.5 ? cur + 1 : 1;
    if (cur > best) { best = cur; bestEnd = k; }
    prev = d;
  }
  const busiest = days.reduce((a, k) => (!a || daily[k].tokens > daily[a].tokens ? k : a), null);

  const sessions = c.sessions.slice().sort((a, b) => b.activeMs - a.activeMs);
  const activeMs = c.sessions.reduce((a, s) => a + s.activeMs, 0);
  const sortObj = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, v]) => ({ name, v }));
  const totalTokens = c.tokens.input + c.tokens.output + c.tokens.cacheRead + c.tokens.cacheWrite;

  return {
    generated: Date.now(),
    lang: LANG,
    user: os.userInfo().username,
    firstDay: days[0] || null,
    lastDay: days[days.length - 1] || null,
    totalTokens,
    tokens: c.tokens,
    usd: c.usd,
    linesAdded: c.linesAdded,
    linesRemoved: c.linesRemoved,
    prompts: c.prompts,
    sessionCount: c.sessions.length,
    activeDays: days.length,
    activeHours: activeMs / 36e5,
    streak: best,
    streakEnd: bestEnd,
    busiest: busiest ? { day: busiest, ...daily[busiest] } : null,
    hours, weekdays,
    daily,
    models: sortObj(c.models, 5),
    tools: sortObj(c.tools, 6),
    toolCalls: Object.values(c.tools).reduce((a, b) => a + b, 0),
    projects: c.projects.sort((a, b) => b.tokens - a.tokens).slice(0, 5),
    longest: sessions[0] || null,
    topSessions: c.sessions.filter((s) => s.title).sort((a, b) => b.tokens - a.tokens).slice(0, 5)
      .map((s) => ({ title: s.title, tokens: s.tokens, prompts: s.prompts, activeMs: s.activeMs })),
    codex: { sessions: codex.sessions, tokens: codex.tokens, decoded: codex.decoded, titles: codex.titles.slice(-5) },
  };
}

(async () => {
  if (!fs.existsSync(CLAUDE_DIR)) {
    console.error(msg(`Could not find ${CLAUDE_DIR}. Do you use Claude Code on this computer?`, `Nie znaleziono folderu ${CLAUDE_DIR}. Czy używasz Claude Code na tym komputerze?`));
    process.exit(1);
  }
  process.stdout.write(msg('Reading Claude Code logs... ', 'Czytam logi Claude Code... '));
  const t0 = Date.now();
  const c = await readClaude();
  console.log(`${c.files} ${msg('files', 'plików')}, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const codex = readCodex();
  console.log(`Codex: ${codex.sessions} ${msg('sessions', 'sesji')}` + (codex.sessions && !codex.decoded ? msg(' (token counts need Node 22.15+ to unpack .zst files)', ' (tokeny wymagają Node 22.15+ do rozpakowania plików .zst)') : ''));
  const stats = buildStats(c, codex);

  const tpl = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8');
  const json = JSON.stringify(stats).replace(/</g, '\\u003c');
  fs.writeFileSync(OUT, tpl.replace('/*__WRAPPED_DATA__*/null', json));
  console.log(`${msg('Done', 'Gotowe')}: ${OUT}`);
  let loc = LANG; try { new Intl.NumberFormat(loc); } catch { loc = 'en'; }
  console.log(`  ${stats.totalTokens.toLocaleString(loc)} ${msg('tokens', 'tokenów')}, ${stats.sessionCount} ${msg('sessions', 'sesji')}, ${stats.activeDays} ${msg('days', 'dni')}`);

  if (!ARGS.includes('--no-open')) {
    const cmd = process.platform === 'win32' ? `start "" "${OUT}"` : process.platform === 'darwin' ? `open "${OUT}"` : `xdg-open "${OUT}"`;
    exec(cmd);
  }
})();

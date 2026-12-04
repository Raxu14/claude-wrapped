'use strict';
// Run with: npm test   (or: node --test test/wrapped.test.js)
// Uses only Node's built-in test runner. Every test works in a temporary home folder,
// so your real ~/.claude and ~/.codex are never read or changed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// messages from wrapped.js are compared in English
process.env.LANG = 'en_US.UTF-8';
delete process.env.LC_ALL;
delete process.env.LC_MESSAGES;

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'wrapped.js');
const { countPlease, installSkill, uninstallSkill } = require(SCRIPT);

// ---------- helpers ----------
function tempHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-test-'));
  test.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

// Runs a script with the given fake home. CLAUDE_CONFIG_DIR and CODEX_HOME point inside it too.
function run(script, home, args, cwd = home) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CODEX_HOME: path.join(home, '.codex'), LANG: 'en_US.UTF-8', LC_ALL: '' };
  return execFileSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8' });
}

function readData(file) {
  const html = fs.readFileSync(file, 'utf8');
  const m = html.match(/const D = (\{.*?\});\r?\n/s);
  assert.ok(m, 'the page should contain the data object');
  return JSON.parse(m[1]);
}

const at = (min) => new Date(Date.UTC(2026, 10, 3, 10, min)).toISOString();
const user = (text, min, extra = {}) => ({ type: 'user', sessionId: 's1', timestamp: at(min), cwd: '/work/demo', message: { role: 'user', content: text }, ...extra });
const reply = (id, min) => ({ type: 'assistant', sessionId: 's1', timestamp: at(min), cwd: '/work/demo', message: { id, model: 'claude-test', usage: { input_tokens: 100, output_tokens: 50 }, content: [{ type: 'text', text: 'ok' }] } });

function writeLogs(home, lines) {
  const dir = path.join(home, '.claude', 'projects', 'demo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 's1.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
}

// ---------- "please" counter ----------
test('counts "please" in many languages', () => {
  const cases = {
    'please fix the bug': { en: 1 },
    'Proszę, popraw to. prosze': { pl: 2 },
    'Poproszę kawę': { pl: 1 },
    'Kannst du das bitte prüfen?': { de: 1 },
    'Por favor, ayúdame': { 'es+pt': 1 },
    'Peux-tu m’aider, s’il te plaît ?': { fr: 1 },
    "s'il vous plait": { fr: 1 },
    'Per favore controlla': { it: 1 },
    'Kan je dit alsjeblieft doen': { nl: 1 },
    'Prosím, oprav to': { 'cs+sk': 1 },
    'Будь ласка, допоможи': { uk: 1 },
    'Пожалуйста, исправь': { ru: 1 },
    'Lütfen düzelt': { tr: 1 },
    'Snälla hjälp mig': { sv: 1 },
    'これを直してください': { ja: 1 },
    'お願いします': { ja: 1 },
    '고쳐 주세요': { ko: 1 },
    '请帮我修复': { zh: 1 },
  };
  for (const [text, byLang] of Object.entries(cases)) {
    const r = countPlease(text);
    assert.deepStrictEqual(r.byLang, byLang, text);
    assert.strictEqual(r.total, Object.values(byLang).reduce((a, b) => a + b, 0), text);
  }
});

test('counts every "please" and mixes languages in one message', () => {
  assert.deepStrictEqual(countPlease('PLEASE please Please, pls and plz'), { total: 5, byLang: { en: 5 } });
  assert.deepStrictEqual(countPlease('please, proszę, bitte'), { total: 3, byLang: { en: 1, pl: 1, de: 1 } });
});

test('does not count words that only contain "please"', () => {
  for (const text of ['I am pleased', 'pleasure', 'unpleasant', 'plsql query', 'bitter taste', 'zaproszenie', 'proszek', 'importplease', 'please_fix', 'compressor']) {
    assert.strictEqual(countPlease(text).total, 0, text);
  }
});

test('ignores code and quoted text', () => {
  assert.strictEqual(countPlease('```\nconsole.log("please")\n```').total, 0);
  assert.strictEqual(countPlease('run `echo please` now').total, 0);
  assert.strictEqual(countPlease('> please do not reply\nfix it').total, 0);
  assert.strictEqual(countPlease('fix it please\n```js\n// please\n```').total, 1);
});

test('handles empty input', () => {
  for (const v of ['', null, undefined]) assert.deepStrictEqual(countPlease(v), { total: 0, byLang: {} });
});

// ---------- the whole script on fake logs ----------
test('the recap counts "please" in your messages only, and keeps no message text', () => {
  const home = tempHome();
  writeLogs(home, [
    user('Please add a login page, please', 0),
    reply('m1', 1),
    user('proszę popraw testy', 5),
    reply('m2', 6),
    user('just do it', 9),
    reply('m3', 10),
    user([{ type: 'tool_result', content: 'please (tool output, not you)' }], 11),
    user('<system-reminder>please obey</system-reminder>', 12),
    user('please (meta message)', 13, { isMeta: true }),
    user('please (from a subagent)', 14, { isSidechain: true }),
  ]);
  const out = path.join(home, 'out.html');
  const log = run(SCRIPT, home, [out, '--no-open', '--lang=en']);
  assert.match(log, /"Please" said: 3×/);

  const D = readData(out);
  assert.strictEqual(D.prompts, 3);
  assert.deepStrictEqual(D.please, { total: 3, messages: 2, byLang: [{ lang: 'en', n: 2 }, { lang: 'pl', n: 1 }] });
  assert.strictEqual(D.totalTokens, 450);

  const html = fs.readFileSync(out, 'utf8');
  for (const secret of ['login page', 'popraw testy', 'just do it']) assert.ok(!html.includes(secret), `message text leaked: ${secret}`);
});

test('the recap works with no "please" at all', () => {
  const home = tempHome();
  writeLogs(home, [user('fix it', 0), reply('m1', 1)]);
  const out = path.join(home, 'out.html');
  run(SCRIPT, home, [out, '--no-open']);
  assert.deepStrictEqual(readData(out).please, { total: 0, messages: 0, byLang: [] });
});

// ---------- the page template ----------
test('every slide language has the "please" texts', () => {
  const tpl = fs.readFileSync(path.join(ROOT, 'template.html'), 'utf8');
  const langs = (tpl.match(/^ {2}[a-z]{2}: \{\r?$/gm) || []).length;
  assert.ok(langs >= 6, 'expected at least 6 languages');
  for (const key of ['plsK', 'plsH', 'plsP', 'plsZero', 'plsS', 'plsShort']) {
    assert.strictEqual((tpl.match(new RegExp(`\\b${key}: `, 'g')) || []).length, langs, key);
  }
});

// ---------- installing as a Claude Code skill ----------
test('SKILL.md has valid frontmatter', () => {
  const md = fs.readFileSync(path.join(ROOT, 'skill', 'SKILL.md'), 'utf8');
  const fm = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  assert.ok(fm, 'frontmatter between --- lines');
  const name = fm[1].match(/^name:\s*(.+)$/m);
  const desc = fm[1].match(/^description:\s*(.+)$/m);
  assert.strictEqual(name && name[1].trim(), 'claude-wrapped');
  assert.ok(desc && desc[1].trim().length > 20 && desc[1].length <= 1024, 'description present and at most 1024 characters');
  assert.match(md, /wrapped\.js/);
});

test('--install-skill copies the skill into ~/.claude/skills/claude-wrapped', () => {
  const home = tempHome();
  const log = run(SCRIPT, home, ['--install-skill']);
  const dir = path.join(home, '.claude', 'skills', 'claude-wrapped');
  assert.match(log, /Skill installed/);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['SKILL.md', 'template.html', 'wrapped.js']);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'wrapped.js'), 'utf8'), fs.readFileSync(SCRIPT, 'utf8'));
  // installing again just updates it
  run(SCRIPT, home, ['--install-skill']);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['SKILL.md', 'template.html', 'wrapped.js']);
});

test('the installed skill runs and writes to the home folder, not the current project', () => {
  const home = tempHome();
  writeLogs(home, [user('please run', 0), reply('m1', 1)]);
  run(SCRIPT, home, ['--install-skill']);
  const project = path.join(home, 'some-project');
  fs.mkdirSync(project);
  const installed = path.join(home, '.claude', 'skills', 'claude-wrapped', 'wrapped.js');
  const log = run(installed, home, ['--no-open'], project);
  assert.match(log, /Done/);
  assert.deepStrictEqual(fs.readdirSync(project), [], 'nothing written into the project');
  assert.strictEqual(readData(path.join(home, 'claude-wrapped.html')).please.total, 1);
});

test('--uninstall-skill removes the skill and nothing else', () => {
  const home = tempHome();
  run(SCRIPT, home, ['--install-skill']);
  const skills = path.join(home, '.claude', 'skills');
  fs.mkdirSync(path.join(skills, 'other-skill'));
  assert.match(run(SCRIPT, home, ['--uninstall-skill']), /Skill removed/);
  assert.deepStrictEqual(fs.readdirSync(skills), ['other-skill']);
  assert.match(run(SCRIPT, home, ['--uninstall-skill']), /not installed/);
});

test('uninstall refuses to delete a folder with other files or another skill', () => {
  const home = tempHome();
  const dir = path.join(home, 'skills', 'claude-wrapped');
  installSkill(ROOT, dir);
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'mine');
  assert.throws(() => uninstallSkill(dir), /other files/);
  assert.ok(fs.existsSync(path.join(dir, 'notes.txt')));

  const other = path.join(home, 'skills2', 'claude-wrapped');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 'SKILL.md'), '---\nname: something-else\ndescription: x\n---\n');
  assert.throws(() => uninstallSkill(other), /different skill/);
  assert.ok(fs.existsSync(path.join(other, 'SKILL.md')));
});

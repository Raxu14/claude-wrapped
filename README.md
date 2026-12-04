# Claude Wrapped

Your time with Claude Code, told in 13 animated slides: tokens, active hours, streaks, favorite tools, longest conversations, how many times you said “please” and a Claude vs Codex face-off.

**One command, no login, nothing leaves your computer.**

> Unofficial fan project. Not created, sponsored, endorsed by or affiliated with Anthropic PBC or OpenAI.

[Landing page with a live demo](https://raxu14.github.io/claude-wrapped/) · [Wersja polska](#polski)

## Quick start

You need Node.js 18 or newer on the computer where you use Claude Code.

```sh
git clone https://github.com/Raxu14/claude-wrapped
cd claude-wrapped
node wrapped.js
```

The script reads your local logs, writes `claude-wrapped.html` and opens it in your browser. Run it again any time for fresh numbers.

## Use it as a Claude Code skill

Install it once and Claude makes your recap whenever you ask:

```sh
git clone https://github.com/Raxu14/claude-wrapped
cd claude-wrapped
node wrapped.js --install-skill
```

This copies `skill/SKILL.md`, `wrapped.js` and `template.html` to `~/.claude/skills/claude-wrapped` (or into `$CLAUDE_CONFIG_DIR/skills` if you set it). Restart Claude Code, then type `/claude-wrapped` or ask "show my Claude Wrapped". Claude runs the script and tells you where the page is. As a skill it writes `claude-wrapped.html` to your home folder, never into the project you are working on.

Run `node wrapped.js --install-skill` again after `git pull` to update the skill. `node wrapped.js --uninstall-skill` removes it. It deletes only that folder, and only if it holds nothing but this skill.

### Options

| Flag | What it does |
| --- | --- |
| `node wrapped.js out.html` | Write the result to a different file |
| `--lang=pl` | Choose the slide language (`en`, `pl`, `de`, `es`, `fr`, `pt`) |
| `--no-open` | Do not open the browser |
| `--install-skill` | Install as a Claude Code skill (see above) |
| `--uninstall-skill` | Remove the skill |

The language defaults to your system locale and falls back to English. You can also switch it with the menu on the slides. In any other language, numbers and dates still use your local format.

## What it reads

| Source | Path | Used for |
| --- | --- | --- |
| Claude Code | `~/.claude/projects/**/*.jsonl` | tokens, models, tools, prompts, times, titles, cost estimate |
| Codex | `~/.codex/sessions/**/*.jsonl(.zst)` and `~/.codex/session_index.jsonl` | session count, titles, tokens (Node 22.15+ needed for `.zst`) |

Files are only read, never changed. The output contains numbers and conversation titles, never the text of your messages. Check the titles before sharing a screenshot.

### The “please” slide

The script counts “please” in your own messages in 17 languages, for example please / pls, proszę, bitte, por favor, s’il te plaît, per favore, alsjeblieft, prosím, будь ласка, пожалуйста, lütfen, snälla, お願いします / ください, 주세요 and 请. It counts whole words only (so “pleased” and “plsql” do not count) and skips code blocks, inline code and quoted lines. Tool output, system messages and subagents are not your messages, so they are not counted either. Spanish and Portuguese share “por favor”, so they are shown together, as are Czech and Slovak “prosím”. Only the counts are kept.

## Add a language

Open `template.html`, copy the `en` block in `I18N`, translate the strings and give it your language code. Plural forms, numbers, dates and weekday names come from the browser's `Intl` API, so only the words need translating. Pull requests are welcome.

## Tests

```sh
npm test
```

The tests use Node's built-in test runner and a temporary home folder, so they never read or change your real logs. They cover the “please” counter, the whole script on sample logs and installing, running and removing the skill. GitHub Actions runs them on Linux, Windows and macOS with Node 18 and 22.

## Privacy

- No account, no login, no network requests from the script.
- The generated page loads fonts from Google Fonts, which receives your IP address. Everything else is inline.
- The page stores only your language choice in `localStorage`.

## Disclaimer

All statistics are estimates computed from local files whose format may change at any time. They may be incomplete or wrong. Dollar amounts are rough estimates at public API prices, not an invoice, an offer or financial advice. The software is provided "as is", without warranty of any kind; see [LICENSE](LICENSE).

Claude and Anthropic are trademarks of Anthropic PBC. Codex and OpenAI are trademarks of OpenAI. Node.js is a trademark of the OpenJS Foundation.

## License

[MIT](LICENSE)

---

## Polski

Twój czas z Claude Code w 13 animowanych slajdach, razem z tym, ile razy padło „proszę” (liczone w 17 językach). Jedna komenda, bez logowania, nic nie wychodzi z Twojego komputera.

```sh
git clone https://github.com/Raxu14/claude-wrapped
cd claude-wrapped
node wrapped.js --lang=pl
```

Potrzebujesz Node.js 18 lub nowszego. Skrypt czyta lokalne logi Claude Code i Codexa, zapisuje `claude-wrapped.html` i otwiera go w przeglądarce. Język slajdów dopasowuje się do systemu, a flaga `--lang` go zmienia. Wszystkie liczby są szacunkowe. Nieoficjalny projekt, niezwiązany z Anthropic PBC ani z OpenAI. [Strona projektu po polsku](https://raxu14.github.io/claude-wrapped/pl.html).

**Jako skill Claude Code:** w pobranym folderze uruchom `node wrapped.js --install-skill`, uruchom ponownie Claude Code i wpisz `/claude-wrapped` albo napisz „pokaż moje Claude Wrapped”. Skill zapisuje stronę w folderze domowym, nie w projekcie, nad którym pracujesz. `node wrapped.js --uninstall-skill` go usuwa. Testy: `npm test`.

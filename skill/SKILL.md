---
name: claude-wrapped
description: Make the user's Claude Wrapped, an animated Wrapped-style recap of their Claude Code and Codex usage (tokens, active hours, streaks, favorite tools, longest conversations, how often they said "please"). Use when the user asks for their Claude Wrapped, their Claude Code stats or recap, or types /claude-wrapped.
---

# Claude Wrapped

The script `wrapped.js` sits in the same folder as this file (the skill's base directory). It reads the
user's local Claude Code logs (and Codex logs, if any), writes one HTML page with animated slides and
opens it in the browser. It needs Node.js 18 or newer and sends nothing over the network.

## Steps

1. Run it with Node, using the full path to `wrapped.js` in this skill's base directory:

   ```sh
   node "<base directory>/wrapped.js" --lang=<code>
   ```

   - Pick `--lang` from the language the user writes in: `en`, `pl`, `de`, `es`, `fr` or `pt`.
     Leave it out for any other language.
   - Add `--no-open` only if the user asks not to open the browser.
   - The page is written to `claude-wrapped.html` in the user's home folder. If the user names a
     different file, pass that path as the first argument.

2. Tell the user, in their language:
   - where the page was saved (the `Done:` line of the output),
   - the short summary the script prints (tokens, sessions, days, "please" count),
   - that the page shows conversation titles, so they should check them before sharing a screenshot.

## Rules

- Only run the script. Do not read, quote or summarize the user's conversation logs yourself.
- Do not change or delete files in `~/.claude` or `~/.codex`.
- If Node.js is missing or older than 18, say so and link https://nodejs.org instead of trying
  another way.
- If the script says no Claude Code folder was found, pass that on. Do not guess numbers.

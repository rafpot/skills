---
name: audio-briefing
description: Turn technical reviews, investigations, plans, or documents into conversational ElevenLabs MP3 audio briefings with chapters. Use when the user asks for a spoken walkthrough, audio summary, podcast-style briefing, or MP3 explanation of work or findings.
---

# Audio Briefing

Turn source material (a review, investigation, plan, diff, or notes) into a natural spoken MP3 briefing in `~/Downloads` using ElevenLabs and FFmpeg.

Everything stays outside project repos: write working JSON and temp chunks to `/tmp`, and write the finished MP3 to `~/Downloads`. Never put secrets in chat, skill files, repos, logs, command arguments, or shell history.

## 1. Disclosure check before ElevenLabs

ElevenLabs receives the spoken script text and retains both text and audio in the account's history (request stitching relies on it), so treat "sent" as "stored there":

- Strip all secrets, credentials, API keys, tokens, and private auth material unconditionally.
- Check for sensitive business, client, financial, or personal details.
  - If the user already gave explicit names and examples for the briefing, use them.
  - If sensitive material is present and they have not stated what may go to ElevenLabs, pause and ask once what to keep real vs. abstract before calling the API.
- Estimate pacing at roughly **900 characters per minute** of speech. If the drafted script exceeds ~8,000 characters (~9 minutes), report the exact character count from `--dry-run` and confirm before spending credits.

## 2. Rewrite for the ear

Never read a document, review, or list aloud as written. Rebuild the material into a flowing spoken script:

- **Personal voice and opening:** Address the user directly in a warm, natural register—like a trusted colleague walking them through what matters. Open straight into the real situation and stakes; skip stiff announcements like "In this briefing, we will cover three sections."
- **Narrative arc with organic transitions:** Tell the story through the actual problem, what was found using the real names and examples the user supplied, why it matters, and what to do next. Bridge between chapters with spoken signposts ("So what actually caused it?", "Here is the catch...", "That brings us to next steps.") instead of reciting section headers—chapter titles belong in the MP3 metadata, not read robotically.
- **Facts vs. suggestions:** Mark verified facts distinctly from hypotheses or recommendations in natural speech ("What we confirmed in the logs is...", "My take—and this is a judgment call—is...").
- **Translate visual artifacts into spoken ideas:**
  - *Tables and lists* become synthesized takeaways ("Two options stand out...", "There are three things to watch for. First...").
  - *Code, file paths, URLs, and SHAs* become plain concepts ("the retry loop in the worker", "the billing settings page").
  - *Numbers, money, dates, and ticket IDs* are written the way a person says them ("just under nine minutes", "about four hundred pounds", "Thursday the seventeenth", "ticket twelve forty"), keeping exact figures only when precision matters.
  - *Acronyms and symbols* are expanded or smoothed when they would sound clunky aloud.
- **Rhythm, punctuation, and paragraph shape:** Use contractions, active voice, and varied sentence length. Use commas and em-dashes for natural breath pauses, and keep paragraphs breath-sized (~250–900 characters) grouped into 2–7 chapters. Strip all markdown syntax (`**`, backticks, headings, pipes, raw URLs).
- **Clear close:** End with a brief spoken recap of the concrete next steps and any decision waiting on the user.

## 3. Preflight, synthesize, balance, chapter, and verify

Write the script JSON to a temporary folder (for example `/tmp/audio-briefing-<slug>/briefing.json`):

```json
{
  "title": "Short Human Title",
  "sections": [
    {
      "title": "Chapter title",
      "paragraphs": [
        "First spoken paragraph addressed to the listener.",
        "Second spoken paragraph continuing the thought."
      ]
    }
  ]
}
```

1. **Always preflight with `--dry-run` first** (zero credits, checks secrets, flags markdown/URL/code/table leaks, checks credential/voice configuration, and reports exact character count):

```bash
node "<skill-dir>/scripts/generate_briefing.mjs" --input /tmp/audio-briefing-<slug>/briefing.json --dry-run
```

Fix any spoken-text warnings (or confirm if over ~8,000 characters), then synthesize with `--strict-script`:

```bash
node "<skill-dir>/scripts/generate_briefing.mjs" --input /tmp/audio-briefing-<slug>/briefing.json --strict-script
```

Recipe defaults (override only when the user asks):
- Voice: saved `defaultVoiceId` in `~/.config/audio-briefing/config.json` (`--voice-id` or `voiceId` in JSON for one-run overrides)
- Endpoint & model: `/v1/text-to-speech/{voice_id}/with-timestamps`, `eleven_multilingual_v2`, `mp3_44100_128`
- Voice settings: `stability: 0.47`, `similarity_boost: 0.78`, `style: 0`, `use_speaker_boost: true`, `speed: 1.0`
- Continuity uses up to three fresh `previous_request_ids` within 90 minutes, falling back to `previous_text`. Only a split inside one paragraph sends `next_text`. This reduces the chance of hearing the next phrase twice.
- The generator protects the timed words and checks both sides of every join in 10 ms frames. It removes detached sounds beyond a quiet break, keeps connected soft breaths and fades only quiet margins. The pauses include quiet time already recorded on both sides. The targets are 220 ms within a paragraph, 450 ms between paragraphs and 900 ms between chapters.
- Each recording gets a constant gain. The generator blends quiet samples from the two sides across the pause, masters the whole track to `-16 LUFS` and builds chapters from the edited sample positions.
- The final MP3 is decoded and checked at **every join** for unexpected sound, abrupt silence, repeated audio, changed speech, level jumps and pause length. The generator also verifies loudness, duration and embedded chapter times and titles. It reports speech-rate warnings and can check the transcript with a configured local Whisper model. These checks cannot judge every pronunciation or change in delivery.

### When a join needs review

If the generator reports an uncertain cut, stop. Give the user the reported location and what went wrong. Inspect the named source chunk or the indicated time in the **unverified** `assembled.mp3` in the preserved work folder. Never deliver that file as the finished briefing. A cut through a word may need a replacement recording. Get approval before spending credits on another take.

For a local recheck, repeat the original command with `--cache-only --work-dir "<preserved folder>" --keep-work-dir --json`. This never looks up the key or requests new audio. It can rebuild with changed pause lengths. Missing or incompatible recordings, including old caches without word timings, stop the run. A normal resume without `--cache-only` can spend credits on any missing or changed chunks.

Clean up `/tmp/audio-briefing-<slug>/briefing.json` once the final MP3 is verified so sensitive script text isn't left behind in `/tmp`.

Do not run live ElevenLabs calls for tests unless the user asks; local fixture tests live in `scripts/test.mjs`.

If `--dry-run` or synthesis reports unconfigured or broken credentials or a missing default voice (or the user wants to set up or switch the secret store or voice), read [`references/setup.md`](references/setup.md) beside this `SKILL.md`: ask the user which 1Password account (`op account list`) and `op://<Vault>/<Item>/<Field>` reference (or macOS Keychain entry) and ElevenLabs voice ID to use (never ask for the raw key), save them with `--configure-1password` / `--configure-keychain` and `--set-voice-id`, verify with `--check-config --verify-secret`, and continue.

## 4. Report back

- **On success:** return a concise summary with:
  - A playable link / absolute path to the MP3 in `~/Downloads`
  - Total duration (`mm:ss`) and the chapter list with timestamps
  - **Actual credits used**, summed strictly from ElevenLabs `character-cost` HTTP response headers (never estimate or assume flat per-character pricing; call out if any chunk omitted the header)
  - How many joins were checked (one fewer than the number of chunks), where detached audio was removed, and any warnings. The `--json` report lists every join under `verification.seams`, with its time in seconds, target and measured pause in milliseconds, and trims on each side.
- **On failure** report the error, chunks received, credits charged this run, any missing cost headers and the preserved `--work-dir` path. Keep the source chunks for review.

# Setup & Secret Storage

The ElevenLabs API key is fetched at runtime into memory by `scripts/generate_briefing.mjs` using a non-secret pointer stored in `~/.config/audio-briefing/config.json` (mode `0600`).

Never put a raw API key in chat, `SKILL.md`, `config.json`, CLI arguments, logs, or shell history.

## 1. Create a restricted ElevenLabs key

In the ElevenLabs dashboard (`Developers` -> `API Keys`):
1. Create a new key with **Text to Speech** access only (leave Voices, History, Projects, and Billing disabled).
2. Save the key directly in 1Password (recommended) or macOS Keychain.
3. Note the ElevenLabs **voice ID** you want to use as your default (from ElevenLabs `Voices` -> voice details).

## 2. Configure 1Password CLI (`op`) — recommended

1. Find the right 1Password account **USER ID** when multiple accounts exist on your machine:

```bash
op account list
```

Use the `USER ID` column (not the URL, since multiple accounts can share `my.1password.com`).

2. Save the non-secret pointer config and default voice ID (no secret touches disk or history):

```bash
node "<skill-dir>/scripts/generate_briefing.mjs" \
  --configure-1password \
  --op-account "<USER_ID>" \
  --op-ref "op://<Vault>/<Item>/<Field>" \
  --voice-id "<ELEVENLABS_VOICE_ID>"
```

3. Verify local tooling and config (spends zero ElevenLabs credits):

```bash
node "<skill-dir>/scripts/generate_briefing.mjs" --check-config
```

To also verify that 1Password can resolve the reference (may trigger a 1Password unlock/Touch ID prompt; still spends zero credits and never prints the key):

```bash
node "<skill-dir>/scripts/generate_briefing.mjs" --check-config --verify-secret
```

## 3. Alternative: macOS Keychain

If you prefer macOS Keychain instead of 1Password:

1. Store the key interactively without placing it in shell history (enter the key when prompted):

```bash
security add-generic-password -U -s "audio-briefing-elevenlabs" -a "$USER" -w
```

2. Point the non-secret config at Keychain and save your default voice ID:

```bash
node "<skill-dir>/scripts/generate_briefing.mjs" \
  --configure-keychain \
  --keychain-service "audio-briefing-elevenlabs" \
  --keychain-account "$USER" \
  --voice-id "<ELEVENLABS_VOICE_ID>"
```

## 4. Change your default voice ID later

```bash
node "<skill-dir>/scripts/generate_briefing.mjs" --set-voice-id "<ELEVENLABS_VOICE_ID>"
```

You can also override the voice for a single briefing with `--voice-id <id>` or `"voiceId"` in the input JSON.

## 5. Optional local Whisper verification

If you download a `ggml-*.bin` model for `whisper-cli`, register its path so every run also checks the final MP3 transcript against the script:

```bash
node "<skill-dir>/scripts/generate_briefing.mjs" --set-whisper-model "/path/to/ggml-base.en.bin"
```

Pass `--whisper-model /path/to/model.bin` on a single run, or `--no-whisper` to skip it for one run.

## 6. Local fixture verification (zero credits)

Run the end-to-end test suite against a local mock ElevenLabs server and synthetic FFmpeg fixtures:

```bash
node --test "<skill-dir>/scripts/test.mjs"
```

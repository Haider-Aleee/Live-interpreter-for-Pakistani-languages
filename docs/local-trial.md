# Try it on your own computer

A small end-to-end test on one laptop: two browser windows, one speaking Urdu, one listening
in English. Uses real LiveKit and Gemini (so you hear real translations) but no Supabase:
meetings live in memory until you stop the server.

## What you need (once)

1. **Tools:** Node 22+, pnpm, uv. In this repo: `pnpm install`, then `cd translator && uv sync`.
   (Open a new terminal first if `pnpm` or `uv` is "not recognised".)
2. **LiveKit Cloud** (free): create a project at cloud.livekit.io, then Settings > API keys.
   Copy the **URL** (`wss://...livekit.cloud`), **API key** and **API secret**.
3. **Gemini API key**: aistudio.google.com/apikey.
4. **A random secret** for the worker and web app to share:
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
5. **Earphones.** Without them, one window's microphone hears the other window's speech.

## Configure

Create `.env.local` in the repo root:

```
BACKEND=local
LIVEKIT_URL=wss://YOUR-PROJECT.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
INTERNAL_API_SECRET=<the random secret>
APP_URL=http://localhost:3000
```

Create `translator/.env.local`:

```
LIVEKIT_URL=wss://YOUR-PROJECT.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
INTERNAL_API_SECRET=<the same random secret>
APP_URL=http://localhost:3000
ENGINE=gemini
GEMINI_API_KEY=...
GEMINI_VOICE=Kore
ECHO_TARGET_LANGUAGE=true
```

Neither file is committed (`.gitignore` covers `.env*`).

## Run

```
pnpm dev
```

This starts the web app (blue `web` lines) and the translator (magenta `agent` lines).
If the translator prints `missing required settings: ...`, add those names to
`translator/.env.local`. Wait for the agent to log that it registered with LiveKit.

## The test (about 10 minutes)

1. **Host.** In Chrome, open http://localhost:3000 > **Create meeting** > **Continue as test host**.
   Title "Trial", choose **Online**, add a glossary term (e.g. `BISP` = `BISP`), turn
   **Save transcript** on, then **Create meeting**.
   *Check:* the share page shows a QR code, a link and a code.
2. **Urdu speaker.** Click **Start meeting**. Name "Ali", language **Urdu**, tick consent, **Join**.
3. **English listener.** Open a second window that does not share cookies (a Chrome
   **Incognito** window, or Edge). Paste the link. Name "Sara", language **English**, consent, **Join**.
   *Check:* each window shows "2 people".
4. **Speak.** Put earphones on. In Ali's window tap the microphone button and say, in Urdu
   with some English words, e.g. *"آج کی meeting میں ہم budget پر بات کریں گے۔"*
   Then mute Ali.
   *Check (Sara's window):* you hear English in a preset voice (not your own voice), and an
   English caption appears. The translator's terminal shows the session starting.
5. **Other direction.** Unmute Sara, say an English sentence, mute.
   *Check (Ali's window):* Urdu audio and a right-to-left Urdu caption in Nastaliq script.
6. **Flag.** In Sara's window, click **That was wrong** under a caption, choose a reason, **Send**.
   *Check:* "Thanks, noted."
7. **Host view.** In the first window go to http://localhost:3000/host and open "Trial".
   Reload after a few seconds.
   *Check:* the Transcript shows Urdu and English side by side, the flagged line is marked,
   the filter works, **Download CSV** opens in Excel with readable Urdu.
8. **Transcript off.** Create a second meeting with **Save transcript** off and repeat step 4.
   *Check:* the host view says no text is stored and shows only line counts; the CSV has
   empty text columns.
9. **End.** On the share page click **End meeting**.
   *Check:* both windows show "Meeting ended", and the link now says the meeting has ended.

## What to note

- Delay: roughly how long from when you start speaking to the first translated word.
- Whether English words inside the Urdu sentence survive in the English translation.
- Anything confusing on screen, at phone width too (Chrome DevTools > device toolbar).

## Known limits of this trial

- **Phones:** browsers only allow the microphone on `https://` pages (or `localhost`), so a
  phone cannot speak into a laptop's `http://` address. Phone tests come with the test
  deployment (Phase 7).
- **Same room:** room mode (one speaker at a time) is not built yet (Phase 4 was skipped).
  Use **Online** for this trial.
- **Sessions:** the translator does not yet replace Gemini sessions on a schedule (Phase 6);
  very long tests may drop a sentence when Google refreshes the connection.
- Stopping `pnpm dev` deletes all meetings in this mode.

# Language test

Before we build meetings, we measure how well the engine handles the way people in Pakistan
actually speak: Urdu and Punjabi mixed with English. The tool streams recorded clips to the
engine at real speaking speed, saves what comes back, and produces a blind score sheet for
bilingual listeners.

Targets (from `BUILD_PROMPT.md`): **85% or more** of sentences judged correct, and a **median
delay under 4 seconds** from the start of speech to the first translated audio. Punjabi stays
switched off in the app (`NEXT_PUBLIC_ENABLE_PUNJABI=false`) until it reaches 85%.

## 1. Get consent first

Every clip needs written consent from the person speaking. The tool refuses any manifest row
whose `consent` column is not `yes`.

Read this to each speaker (in Urdu or Punjabi if they prefer) and keep their signed or
messaged "yes" with the date:

> We are testing a live translation app. We will record you reading or saying a few sentences.
> The recording will be sent to Google's Gemini service to be translated, and a small group of
> bilingual listeners on our team will hear the result to judge its quality. Recordings are kept
> only on [owner]'s computer, are never put on the internet or in our code repository, and will be
> deleted when the test ends. You can ask us to delete your recordings at any time. Taking part is
> voluntary. Do you agree?

Do not record anyone under 18, and do not record real meetings where others have not agreed.

## 2. Record the clips

- **Device:** an ordinary phone, held about 30 cm from the mouth, as people will use the app.
- **Length:** 5 to 20 seconds each, one to three sentences. Leave about one second of silence at
  the start (the delay is measured from the start of speech after silence).
- **Format:** anything the phone records (m4a, ogg, wav, mp3). The tool converts it to 16 kHz mono.
- **People:** at least 4 speakers, mixed gender and age, with different regional accents.
- **Names:** use `<speaker>_<category>_<n>`, for example `s01_mixed_03.m4a`. No real names.

Aim for at least 10 clips in each category:

| Category (`category` column) | What to record | Example |
| --- | --- | --- |
| `plain_urdu` | Formal or everyday Urdu with no English | آج کا اجلاس تین بجے شروع ہوگا۔ |
| `mixed_urdu_english` | Urdu with English words and phrases, as people really talk | آج کی meeting میں budget approve کرنا ہے۔ |
| `punjabi` | Pakistani Punjabi, also mixed with English | اج دی meeting وچ budget تے گل کرنی اے۔ |
| `names_numbers` | Names, numbers, dates, amounts, acronyms | 15 مارچ کو BISP کے دفتر میں ڈھائی لاکھ روپے جمع ہوئے۔ |
| `noisy` | Any of the above with a fan, traffic or chatter in the background | |

Also record a few English clips (`source_lang` = `en`, translated into Urdu) so the other
direction is covered.

Put the clips in `evals/clips/`. Git ignores that folder, and the tool writes results to
`evals/out/`, which git also ignores. **Never commit clips, results or score sheets.**

## 3. Write the manifest

Copy `manifest.example.csv` to `evals/clips/manifest.csv` and add one row per clip:

| Column | Meaning |
| --- | --- |
| `clip_id` | Letters, numbers, `-` and `_` only; unique |
| `file` | File name, relative to the manifest's folder |
| `source_lang` / `target_lang` | `ur`, `pa` or `en` |
| `category` | One of the categories above |
| `consent` | `yes` once you hold the speaker's consent |
| `sentences` | How many sentences the clip contains (scorers judge each one) |
| `english_words` | English words or phrases in the clip, separated by `;`. The tool checks that each one survives in the English translation |
| `reference_text` | What was said, written down. Helps scorers; optional |

## 4. Run it

Everything runs inside the worker's virtual environment (`translator/.venv`), so nothing is
installed globally. First, `cd translator && uv sync` once.

**With the fake engine** (free, no key; checks the tool itself):

```bash
cd translator
ENGINE=fake uv run python ../evals/run_eval.py --manifest ../evals/clips/manifest.csv
```

On Windows PowerShell, set the variable first: `$env:ENGINE="fake"`.

**With Gemini** (costs money): put `ENGINE=gemini`, `GEMINI_API_KEY` and `GEMINI_VOICE` (a preset
voice name, for example `Kore`) in `translator/.env.local`, then:

```bash
cd translator
uv run python ../evals/run_eval.py --manifest ../evals/clips/manifest.csv
```

The tool prints the estimated streaming minutes and cost and asks before it starts. Each clip is
run twice, with echo on and off (`--echo on` or `--echo off` runs one setting). Other options:
`--glossary file.csv` (columns `source,target`), `--limit N`, `--tail SECONDS`. Keep `--speed` at
1.0 for real measurements; delays measured at other speeds are not meaningful.

Each run creates `evals/out/<run id>/` with:

- `audio/<item>.wav`: translated audio, 24 kHz
- `results.csv`: both texts, delays, errors, and the automatic English-word check
- `score_sheet.csv`: the sheet for listeners
- `run.json`: engine, model, voice, settings and the exact instruction sent

The delay here is measured on your own connection, from the moment the start of speech is sent to
the moment the first translated audio arrives. It does not include LiveKit or mobile data, so the
real figure in the app will be higher. Phase 7 measures it from a phone in Pakistan.

## 5. Score it

Give each scorer a copy of `score_sheet.csv` and the `audio` folder. Scorers must understand both
languages well. The sheet is **blind**: rows use random item IDs and never show whether echo was
on or off, so scorers cannot favour one setting. Do not tell them.

For each row, listen to `audio_file` (read `target_text` and `reference_text` too) and fill in:

| Column | How to fill it |
| --- | --- |
| `sentences_correct` | How many of `sentences_total` sentences a listener would understand correctly: same meaning, nothing important missing or added. Wording does not have to match |
| `english_words_missing` | How many English words or phrases from the original are missing or wrong in the translation. Leave blank to use the automatic check |
| `names_numbers_correct` | `yes` if every name, number, date and amount is exact, otherwise `no` |
| `audio_problems` | Anything wrong with the sound: cut off, robotic, repeated words, echo, silence |
| `scorer` | Your initials |
| `notes` | Anything else |

Two scorers per clip is better than one; disagreement shows where the judgement is unclear.

## 6. Summarise

```bash
cd translator
uv run python ../evals/summarise.py --run ../evals/out/<run id> \
    --scores path/to/scorer1.csv path/to/scorer2.csv
```

It prints, and saves as `summary.md`, a table by source language and echo setting: sentences
judged correct, missing English words, and median first-audio delay, each marked against the
target. Use it to choose the default echo setting and to decide whether Punjabi can be switched on.

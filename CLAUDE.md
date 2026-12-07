# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A static, no-build, no-dependency web app that visually and audibly walks a handbell choir through a song. Each song is a plain HTML page paired with a JS file that declares the notes; `Bells.js` (shared by every song) renders the notes as animated on-screen cues and optionally plays the corresponding tone via the Web Audio API. There is no build step, package manager, server framework, or test suite — everything runs by opening an HTML file in a browser. Live version: https://tinclon.github.io/Handbells/All.html

## Running/developing

Open any song's `.html` file directly in a browser (or `All.html` for the index of all songs). No install or build step exists. To check a change, open the file and click the title bar to start playback.

## Repository layout

- `All.html` — static index page linking to every song, grouped under `Primary`, `Christmas` (further split into Hymns / Children's Songbook / Other / 🎅-tagged secular songs), and `Other`. When adding a new song, add both the song files and a link here in the matching section.
- `Bells.js` — shared engine, loaded by every song page. Defines the `Bells` note table (name → CSS color + frequency), the `Song(title, song, tempo, tempoBeat)` entry point, note animation/audio playback, tempo/mute/pause/reset controls, and the "bell guide" (the legend of which physical bell/person is assigned each note, editable by clicking and persisted to `localStorage`).
- `Bells.css` — shared styling/animation (loaded by every song page) for the title bar, transport controls, and the note animation keyframes.
- `<Category>/<Song Name>.html` — thin per-song page: links `../Bells.css`, `../Bells.js`, and `<Song Name>.js` in that order, and provides the `title`/`guide`/`goal`/`canvas` container divs that `Bells.js` populates.
- `<Category>/<Song Name>.js` — the song data itself: one or more arrays of note-lines (see below), followed by a single `Song("Title", data, tempo, tempoBeat)` call that boots the page.
- Categories are directories: `Primary`, `Christmas`, `Basic`, `Other`. Song title and containing directory should match the display name (spaces and apostrophes allowed in filenames).

## Song data format

Each song JS file defines an array of "line" objects, where each object's keys are part names (e.g. `"Melody"`, `"Harmony"`, `"Bass"`, or descriptive names like `"Verse"`/`"Chorus"`) — these become clickable/toggleable columns rendered side-by-side. Each part maps to an array of note objects:

```js
{"n": "c", "d": 1/4}
```

- `n`: note name, must be a key in the `Bells` table in `Bells.js` (e.g. `"c"`, `"c#"`, `"a low"`, `"c high"`), or `"r"` for a rest. The table only spans `a low`/`a# low`/`b low` (A3-B3) through `c high`...`e high` (C5-E5) — there is no plain `c`/`d`/etc. below A3 or above E5. A note outside this range must be transposed by whole octaves into it; do this per-note (clamping only the outliers) rather than shifting the whole part, if a single shift doesn't bring everything in range.
- `d`: duration as a fraction of a **whole note** (so `1/4` = quarter note, `1/8` = eighth, `1/16` = sixteenth), not a fraction of a beat. A dotted note is written as a sum, e.g. `1/4 + 1/8` for a dotted quarter. `tempo` (beats per minute) and `tempoBeat` (`1 / (whole-note-fraction that equals one beat)`, e.g. `4` for a quarter-note beat, `1/(1/4 + 1/8)` for a dotted-quarter beat in compound/6-8 time) together convert these fractions to real time — this is set in the trailing `Song(...)` call, see below.

Comments above each note/group conventionally quote the corresponding lyric.

Multiple parts in the same line object play concurrently as separate columns; multiple line objects in the song array play sequentially left-to-right as separate horizontal sections on the canvas.

## Sheet music reference

Sheet music for many of these songs (particularly the `Primary` and Children's Songbook entries under `Christmas`) can be found at https://www.churchofjesuschrist.org/media/music/collections/childrens-songbook?lang=eng

## Transcribing a song from sheet music

Applies regardless of source (churchofjesuschrist.org, IMSLP, a scanned PDF, etc.). Prefer a machine-readable source (MusicXML/`.mxl`) over reading a score image when one is available — it gives exact pitches/durations/lyrics/structure — but always cross-check against a rendered image of the actual score before trusting it (see below).

1. **Watch for chord-note inversion when a melody+accompaniment source is really a piano/guitar lead sheet.** Many arrangements notate the vocal melody as two-note chords on the treble staff, where one note is the sung melody and the other is a doubled harmony/accompaniment note — which one is on top is not consistent across sources, so verify per song, don't assume. If extracting from MusicXML, naively taking a `<note>`'s first-listed pitch and discarding its `<chord/>`-tagged partner picks whichever voice happens to be entered first in the file, which is not reliably the melody. Confirm which note is the melody by matching lyric placement against the rendered score image, and by checking that the extracted line moves the way an actual vocal melody would (mostly stepwise, matching the shape of the lyric phrasing) — a melody line that leaps around erratically is a sign the wrong chord-note was picked.
2. For the accompaniment/bass part, when the bass clef is also written as stacked chords (rolled/arpeggiated piano voicing), take the **lowest** note per beat as the single bass line.
3. **Merge tied notes into one longer note; don't emit each tied segment as a separate note.** A tie joins two written notes of the same pitch across a bar or beat boundary into one continuous sound — the correct transcription is a single note whose duration is the sum of the tied segments, not two consecutive notes. In MusicXML this is a `<tie type="start">`/`<tie type="stop">` pair (also mirrored in `<notations><tied .../>`) on consecutive same-pitch notes in the same voice — check for these explicitly and merge them (sum the durations, drop the second note) rather than only reading `<pitch>`/`<duration>` per note. Also check every voice actually present in a measure, not just voice 1: a tie on the voice you intend to skip doesn't affect your extraction, but don't assume a tie belongs to the part you're pulling without checking `<voice>`.
4. Work out the actual playback order before transcribing: read repeat signs, `D.S. al Coda`/`D.C. al Fine`, "to Coda", 1st/2nd endings, etc., and write out the full sequence of measure numbers you intend to play (e.g. `1-27, 11-17, 28-45, 47`) before pulling notes, rather than transcribing top-to-bottom. In MusicXML this means reading the `<direction-type>` elements for `segno`, `coda`, `words`, and `<barline>` `repeat`/`ending` elements — and watch for inserted unnumbered measures (e.g. `X1`) that break naive numeric ordering.
5. After transcribing, sanity-check by summing each part's `d` values — they should match across parts (each part must total the same duration, since they play concurrently) — and verify every `n` is a valid `Bells` key (see the note-range caveat above).

## Transcribing from a churchofjesuschrist.org sheet-music page

The `/media/music/songs/<slug>?lang=eng` pages are JS-rendered SPAs — `WebFetch` and plain `curl` only return a loading shell, not the music. Instead:

1. `curl -s -L "<page-url>" -A "Mozilla/5.0"` and grep the HTML for `.mxl` and `.pdf` asset URLs (e.g. `grep -oE '"[^"]*\.(mxl|pdf)"'`) — the page embeds direct links to a MusicXML (`.mxl`, a zipped `.musicxml`) and a rendered PDF of the same arrangement.
2. Download and `unzip` the `.mxl` to get the `.musicxml`.
3. Render the PDF to images to visually verify the XML against the actual score (`pdftoppm -png -r 200 file.pdf page` — install via `brew install poppler` if missing) before transcribing (see the chord-inversion caveat above).

## Optical Music Recognition (OMR) for faster transcription

[Clarity-OMR](https://github.com/clquwu/Clarity-OMR) is a tool that converts sheet music PDFs directly to MusicXML, eliminating manual note/rhythm transcription. This is recommended for future songs to avoid the tedious manual rhythm-reading process.

**Current setup status:** Venv and dependencies installed at `/private/tmp/claude-502/.../scratchpad/Clarity-OMR/`, but SSL certificate verification failures on macOS prevent model downloads from HuggingFace. See `CLARITY_OMR_SETUP.md` in this repo for workarounds (Docker, manual model download, or Linux).

**Setup once SSL is resolved:**
```bash
cd /path/to/scratchpad/Clarity-OMR
source ../clarity_env/bin/activate
python omr.py /path/to/sheet_music.pdf -o output.musicxml
```

Output MusicXML can be parsed to extract exact pitches, durations (including tied notes and dotted values), and lyrics—far more reliable than manual PDF reading.

## Adding a new song

1. Create `<Category>/<Song Name>.html` copying an existing song's HTML (only the two script `src` filenames and nothing else typically changes).
2. Create `<Category>/<Song Name>.js` with the note-line arrays and a trailing `Song(...)` call.
3. Add a link to it in `All.html` under the correct `<h3>`/`<h4>` section.

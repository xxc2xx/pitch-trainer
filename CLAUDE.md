# pitch-trainer

Client-side ear-training + music-learning PWA. `index.html` plus a few
classic-script modules (below), no backend, no build step. Tone.js/
Web Audio for pitch and beat detection. `sw.js` + `manifest.json` for PWA
install; service worker always re-fetches the HTML fresh, only caches
icons.

## Music ecosystem modules (added 2026-10-05)

Hear → See → Play → Integrate, built for a 4-year-old first (plan:
`~/.claude/plans/bubbly-rolling-milner.md`). Each is a classic `<script src>`
that sets a global, loaded before the inline script:

- `music-core.js` → `MusicCore`: Boomwhackers palette (C red … B pink),
  Figurenotes octave shapes, `LEVELS` (sprout/bloom/grow — one engine,
  three presentations), the **Take** shape (`notes:[{m,t,d,v}]`, times in
  BEATS), token interop with the old `"F4:1 R:1"` format, 6 built-in songs,
  IndexedDB store `music-eco` (shared with beat-hive: same origin).
- `piano.js` → `PianoV2`: generated keys over any MIDI range, minimap
  slider, zoom, two-row, multi-touch + glissando via Pointer Events.
- `songs.js` → `Songs`: Songs tab — shelf, colour lane (Sprout) / colour
  staff (Bloom/Grow); 👂 Listen and 🎵 Play along scroll on the audio clock
  (per-level timing windows, Sprout never scored down), 👆 Step by step
  (wait mode), 🎤 Sing it, stickers. Computer keys (G=C4…) work in Keys and
  Songs through `kb.press/release`. Imported songs with an original
  recording use it as the clock (`media.currentTime` → `MC.secToBeat`):
  ▶ Watch/👂 Listen plays her video/MP3 with notes in sync, speed 50–100 %
  (`preservesPitch`), 🔁 A–B loop, tap the strip to seek. A refused
  `play()` resets to step mode ("▶ Tap again") rather than a dead Stop.
- `sound.js` → `Sound`: instrument voices. Sampled via smplr (lazy from
  jsDelivr): Steinway grand (ONE velocity layer, ~5.8 MB — all five are
  ~20 MB; velocities are clamped into it or notes go silent), CP80 e-piano,
  GM soundfonts for guitar/bass/strings. Synth fallback until loaded or
  offline. `noteOn`/`noteOff` = press-and-hold sustain; `schedule`/`cancel`
  by tag for Songs. Safari gets .m4a (smplr skips ogg there).
- `midi.js` → `Midi`: her physical keyboard via Web MIDI (Chrome/Edge/
  Firefox — NOT Safari/iPad). Notes route through `kb.press/release`, so a
  MIDI key = a tap (sound, song, recorder). Sustain pedal, velocity-0
  note-off, drum channel ignored, range learned (`musicEco_kbRange`).
- `songfile.js` → `SongFile`: exact imports — MIDI (own SMF reader, melody
  track picked by name or highest busy track) and uncompressed MusicXML
  (voice 1, ties, chords skipped). `writeMidi` for tests/export.
- `addsong.js` → `AddSong`: ➕ Add a song — video/audio file, capture a
  Chrome tab's audio (`getDisplayMedia`, desktop Chrome), MIDI/MusicXML,
  sing it. Audio sources keep the original blob + `sync.offsetSec` for the
  synced player; tempo from `MC.estimateTempo` (onset grid fit).
- ✨ Better notes (Song page, songs with a recording): `Hear.analyzeRemote`
  → user's HF Space `~/song-analyzer` (Demucs → melody, beats, chords, key;
  Gradio upload → call → SSE, same protocol as OMR). Address stored in
  `musicEco_analyzerUrl`; `MC.songFromAnalysis` maps seconds → beats on the
  returned beat map and adds `parts.chords` (shown above the notes).
- `studio.js` → `Studio`: ✏️ Fix notes — piano roll over the original's
  loudness envelope; tap a note then press the right key (screen or MIDI)
  to fix it by ear; nudge/length/split/delete, double-tap adds, undo,
  practice part (`section`), 🪄 Easy (drop slivers, merge splits, fit to
  her learned range). Starter songs save as "(my version)" copies. Pointer
  maths use clientX − rect (offsetX proved unreliable).
- 👨‍👧 Together (Song page): MIDI = her (song, scored); screen/computer keys
  = Dad (`Sound.noteOnAs('parent')`, e-piano, never scored). Dad's part =
  song's `parts.chords` or `MC.autoChords` (I/IV/V/vi per bar); current
  chord's tones outlined (`kb.setDad`), keyboard widens to C3–C6.
- 📄 Export (Song page): `SongFile.writeMusicXML` (bars, ties across
  barlines, rests, key/time/tempo, chord symbols; validated against the
  W3C MusicXML 3.1 XSD) and `writeMidi(song,{chords:true})` (melody +
  chords tracks). Print from MuseScore. Round-trip tests in core-test.
- `sw.js`: HTML/JS revalidated every load (`cache:'no-cache'`; navigations
  refetched by URL) — Pages' 10-min HTTP cache served stale modules in
  testing. Cache name prefix `pt-`; only own caches are cleaned (Beat Hive
  shares the origin, prefix `bh-`).
- **Curriculum = her Yamaha Junior Music Course: FIXED do (do = C).** Echo,
  cards and writing all name notes Do/Re/Mi (🌱) → "Do · C" (🌸) → C (🌳).
- `echo.js` → `Echo`: 🎤 hear a tune → sing it back (judged by intervals,
  any octave) → find it on the keyboard. Stages follow Yamaha: do-re →
  do-re-mi → …fa → C position → la → high/low do → all seven. One mic per
  session, opened inside the tap (iOS). State: `MC.log` item `echo` (`v:2`).
- `notes.js` → `Notes` (🧠 Notes tab; a 2nd instance runs Today's steps in
  the Songs view): 🃏 key cards, 🔢 low/middle/high, 🎼 G clef (F clef
  unlocks via `Notes.fUnlocked`), ✏️ write (put → trace → write by card box;
  freehand head/stem analysis in `analyzeWrite`). Leitner boxes per card
  (`card:<game>:<m>`, ≤ one box up per day), decks unlock at ≥ 85 %.
- `today.js` → `Today`: daily path Echo → Notes → Write → Learn (2-bar
  phrase: step-by-step then play along) → Review (spaced repetition via
  `MC.srsNext`) → Prize. Song state `song:<id>`; progress in
  `localStorage.musicEco_today`.
- `progress.js` → `Progress`: parent page in the (hidden) stats view, opened
  by HOLDING ⚙︎ on the piano bar 1.5 s. Weekly summary text, latency
  calibration (`musicEco_latencyMs`, used by Play-along judging).
- Practice log = IndexedDB `MusicCore.ns('music-learn')` (music-core 1.2.0,
  see "Learning store" below). `MC.log` keeps its old calls on top of it.
  Never bump `music-eco` / `music-eco-log`: old staging builds still open
  them. Play along stores per-note `dtMs`/`vel`.
- `hear.js` → `Hear`: live sing → Take (segmentation, key-snap, octave
  normalise); offline basic-pitch (Spotify, TF.js) loaded lazily from
  jsDelivr for audio files. Live pitch = `Hear.mpm` (McLeod NSDF; frames
  under clarity 0.8 count as silence) → `Hear.pitchTracker` (5-frame
  median, octave-slip fold, note hysteresis ±0.7 semitone / 3 frames) so
  the 🎤 Listen note doesn't flicker on a wobbly child's voice.
- Computer keys (Keys/Songs): ⇪ A–' ⏎ white, Q W–] black (Caps Lock = one event per press on Mac → a 350 ms tap); mapped by `e.code` (works with a Chinese
  input source / non-US layout). G = middle visible white key; the map
  follows user slides/zoom only — `onView(c,{auto})` auto-scrolls (song
  target, her MIDI key, Listen) leave the letters where they are.

**beat-hive carries vendored copies of `music-core.js` and `hear.js`.**
Edit here, then `tools/sync-core.sh`; beat-hive's `tools/qc.js` fails on
drift. `node tools/core-test.mjs` is the gate for music-core.

Keys are 30px minimum; Sprout locks to C4–C5 (the classroom bell set).
Chrome only treats touch *pointerup* as a user gesture, so the piano resumes
its AudioContext on both edges (`ensureKbCtx`).

## Shared-module governance (2026-10-24)

pitch-trainer is the source of truth for the engine modules other apps vendor:
`music-core.js`, `hear.js`, `midi.js` (beat-hive, music-garden), `sound.js`
(music-garden), `echo.js`, `notes.js` (music-garden, from PR3).

- Each starts with `/* @shared <name> <semver> */` and exports `VERSION`.
  major = removed/renamed export or changed return shape, minor = additive,
  patch = fix. Bump header + `VERSION` together, then
  `node tools/shared.mjs manifest` (rewrites `shared-manifest.json`, the
  API read by running each module in a stub window).
- `node tools/shared.mjs check` — fails if the API change doesn't match the
  bump (or code changed with no bump).
- `tools/consumers-test.sh` — runs every consumer's own gate against the
  candidate modules in a throwaway copy. Must pass before pushing a shared
  change.
- `tools/sync-core.sh [dir…] [--major] [--to <commit>]` — copies modules +
  `tools/shared.mjs` into consumers and writes their `vendor.lock.json`. A
  major bump is refused without `--major`; `--to` rolls a consumer back.
- `node tools/governance-test.mjs` — failure injection for all of the above.

## Environment isolation (2026-10-24)

Live, staging and localhost share one origin. `MusicCore.env()` is `''`
(live), `stg` (`/staging/`), `dev` (localhost) or `test` (`?env=test`);
`MusicCore.ns(name)` scopes a storage name to it, `adoptKey(name)` copies an
old un-scoped value once (never deletes). The four keys live reads
(`pitchTrainer_flowSessions/flowAttempts/onboarded/avatar`) go through it,
so staging no longer writes into live Beat Stats. Since PR3 the IndexedDB
stores are env-scoped too (`music-eco@stg`, `music-learn@stg`, …).

## Learning store (music-core 1.2.x, 2026-10-25)

`MusicCore.learn()` = one env-scoped IDB `music-learn<ns>` with stores
`sessions` (idx day, kind), `attempts` (idx sessionId, day, skill), `items`,
`meta`. Contracts in music-garden `docs/plan/00-overview.md` D2.
- `begin(f)` → handle `{attempt, pause, resume, end(status, summary, items)}`;
  attempt ids are `<sessionId>.<seq>`, every write is a `put` (retries are
  idempotent); `end` applies derived items once (`applied` flag).
- `recover()` (run by `MusicCore.ready()`) marks other pages' open sessions
  `interrupted`; `export()` / `import(j)` (import never overwrites an item).
- Storage failures never throw into the app: `learn().health` +
  `MusicCore.onStorageError(fn)`. Invalid records are dropped and counted.
- Adapters: `idbAdapter` (real) / `memAdapter(stores, faults)` (tests).
  Key ranges may be open-ended (`_rangeOf`; real IDB throws on
  `bound(undefined)` — found only in Chrome, keep the core-test).
- Staging migration (in `ready()`, env `stg` only): copy-only from
  `music-eco-log` and `music-eco` into the `@stg` stores; markers
  `migrated_log_v1` / `migrated_content_v1` in the new `meta`, set with the
  last write, so a failed copy retries without duplicates. Legacy stores are
  never written: rolling back to an old staging build still works (drilled
  in Chrome 2026-10-25).

## Appearance, practice view, Songs keyboard (v6 handover Stage A, 2026-10-26)

Spec: Codex's consolidated handover v6 (Codex owns visuals/assets; we own
implementation). Stages B–D (Falling notes, mic instrument path, learning
loop) are not done yet.
- **Themes**: `Studio` (default, navy) / `Storybook` (light), header switch.
  Every shell colour is a CSS token on `:root[data-theme]` (index.html top of
  `<style>`); songs.js / piano.js use the same tokens (piano.js with the old
  colours as `var()` fallbacks so it still drops into other apps). Canvas
  colours come from `palette`, read ONCE per theme change (`applyTheme`),
  never per frame. Pitch colours stay `MusicCore.colorOf()`. Storybook
  characters: slot `#storyAccent`, artwork pending from Codex — unnamed,
  never the child's name or likeness (public repo).
- **Practice view** (Songs, above the canvas): `Rhythm lane` (default) /
  `Score`, independent of the level (`d.getView()` in songs.js; falls back
  to `level.see`). Locked while Listen / Play along runs. Falling notes is
  hidden until its renderer exists (Stage B).
- **Songs keyboard**: starts at G3–G4 (8 equal white keys, C4 centre at
  43.75%) over at least C2–C6 (Bloom/Grow keep their wider ranges), overview + −/+ enabled even on Sprout;
  `#pbRange` shows the real ends. Her slide/zoom is saved; app auto-scrolls
  to a note are not. Other tabs keep their own position.
- piano.js: black keys cut in half by the view edge are hidden and
  untappable (`.pv2-cut`); a lit (target) white key no longer covers a
  black key's tap area.
- Prefs: one env-scoped key `MC.ns('pitchTrainer_prefs')` =
  `{view, theme, kb:{start, view}}`; damaged values fall back to defaults.
- Known follow-ups: the Beat tab canvas stays dark in Storybook; Sprout
  still folds song notes into its own range (`fitToRange`) — revisit with
  Stage B's off-screen range cue; yellow noteheads on the white Storybook
  staff need an outline (Stage B).

## Practice length + her book exercises (2026-10-26)

Pitch Trainer is now the child's app (Music Garden being retired). songs.js:
- `EXERCISES`: her Yamaha book's short phrases (from Garden), shelf section
  "📘 Her book — exercises", our own titles, no lyrics.
- `arrangeFor(take, phrase, bpm)`: Listen + Play along play a practice
  arrangement — exercises ≥ 8 repeats AND ≥ 20 s; other songs repeat whole
  only when shorter than 20 s; recordings never. Whole bars (closing rest
  counts), real tempo, one clock, one result after the final bar. Step by
  step walks the phrase once. "Repeat n of N" / "🔁 8× · 25 s" in `#sgArr`;
  cards show the length. `node tools/songs-test.mjs`.
- Songs keep their real octave on the Songs keyboard (`d.songRange()`),
  instrument input is exact MIDI; only Sing it is octave-forgiving.

## sound.js 1.0.1 — timed sampled notes (2026-10-26)

smplr 1.1.0's stop function CANCELS a note still waiting in its 200 ms
lookahead queue and stops every voice sharing the stopId, and takes a
NUMBER time. 1.0.0 called it right after scheduling (to set the note end)
and passed `{ time }`: tagged tunes lost every note after the first (Garden
"Hear it" on iPhone), and releasing a key never stopped a sampled note.
1.0.1 passes `duration` to smplr and calls stop(time) only to cancel/release.
`node tools/sound-test.mjs` replays smplr's rules with a fake instrument;
`node tools/sound-test.mjs <old sound.js>` shows the old bug.

## Music Garden moved out (2026-10-24)

The kid-facing Music Garden now lives in its own repo, `~/music-garden`
(github.com/xxc2xx/music-garden). It vendors engine modules from here (see governance above).

## Modes (tabs)

`listen` (real-time pitch feedback, plus ⏺ Sing a song / 📁 From audio →
Take), `songs` (follow-along), `keys` (Piano v2 free play, ⏺ records a Take), `flow` (beat/rhythm practice — has real
attempt+outcome data), `stats` (practice history dashboard), `play`
(sheet-music photo → playback via Claude Vision or an OMR server), `dj`
(pads/scratch/sequencer).

## Practice logging (added 2026-08-17)

Ported from the shadow/eval/adjudicate architecture built for the
busy-brain QC gate the same week (`~/busy-brain/claude-config/
ARCHITECTURE.md` is the reference). **Flow mode only** — `listen` shows
deviation from the *nearest* note, not an *intended* one, so there's no
real correct/incorrect signal there yet. Adding a target-matching quiz to
Listen mode is a legitimate future feature; don't retrofit fake scoring
onto it in the meantime.

localStorage keys:
- `pitchTrainer_flowSessions` — one row per practice session (start→stop),
  capped at 500. The durable trend source; the Stats tab reads this.
- `pitchTrainer_flowAttempts` — ring buffer of individual beats, capped at
  ~1500. Raw detail, not currently surfaced in the UI beyond aggregation.

Outcome classification (`classifyBeatOutcome`, `qc_log_writer.py`-shaped —
see the function itself) uses fraction-of-beat-period thresholds, not
fixed ms, so it stays meaningful across tempos. Three buckets —
`HIT_TIGHT`/`HIT_LOOSE`/`MISS` — reusing the app's own existing
green/gold/red accuracy language rather than new terminology.

Session-grain persistence, not per-beat writes (buffer in memory, flush at
`stop()` and on a `visibilitychange` safety net — iOS doesn't reliably
fire `beforeunload`).

## Avatar onboarding (added 2026-08-17)

First-load gate (`#avatarGate`) — upload/take a photo, pixelate client-side
(canvas downscale + `imageSmoothingEnabled=false` upscale, no library),
store as a ~240px PNG data URL. `pitchTrainer_onboarded` gates whether the
gate shows; `pitchTrainer_avatar` holds the image. Header badge
(`#avatarBadge`) reopens the gate for redo.

## Rules

- Run `python -m py_compile <file>` after any Python edit (n/a here — no
  Python in this repo, this rule is inherited convention).
- No backend, no npm/build step — keep it that way. Any new feature needing
  server-side logic is a bigger architectural decision, not a quick add.
- Verify JS changes with `node --check` on the extracted `<script>` block
  and on each module
  before considering a change done — no test suite exists, this is the
  cheap first gate. See commit history from 2026-08-17 for the pattern
  (extract script, `node --check`, then real browser verification via
  claude-in-chrome for anything DOM/canvas/localStorage-dependent).

## Kid mode (revamp/kid-mode, 2026-12-18)

The app opens in kid mode (`body.kid`): Songs only, no tabs / theme /
avatar wall / piano bar. Home = this week's song (big card) + up to 6
songs she finished (`pitchTrainer_learned`, newest first). A song opens
straight into the piano turn: 👂 Hear · 🎤 Sing (guide at 0.8× speed, no
mic) · 🎹 Play (wait mode, 4-note parts, wrong key = gentle retry); Again /
Next / 🏠 at the end. Grown-ups: hold ⚙︎ (top right) 1.5 s → full app;
"👧 Her turn" tab goes back. In a song's Grown-ups panel, "⭐ Set as this
week's song" (`pitchTrainer_thisWeek`, default = first book exercise).
Both keys go through `MC.ns()`.

Class songs come from the Mac: nueava-listen `eval/build_own_songs.py`
writes song.json files under ~/nueava-data (never in git); AirDrop the video +
its song.json to the iPad and pick both together in Add a song. A song.json
whose score alignment was rejected (`score.accepted === false`) is saved as
`rough` so the parent sees the "add the sheet" note.

Song page (19 Dec): keyboard C3–C5, C4 centred (`kidPiano()` in
`pianoCfg`); names / colours on the keys off by default, Do and 🎨 toggles
(`pitchTrainer_kidKeys`). Left = the part on a treble staff (SVG,
`kidSheet`) with a beat-light row; right = per-note results. 🎹 Play counts
in one bar (clicks + lights) and the beat keeps going: each note is judged
against its own beat (±¼ beat = on the beat, >¾ = missed), not against her
previous note. High/low: a wrong key says higher ⬆ / lower ⬇. Smooth / sticky
= hold time vs the note's length (key-up via `songs.onKeyUp`); loud / soft =
MIDI velocity only (screen keys can't tell). 🐘🐭🫧🐸 goal chips
(`pitchTrainer_kidGoals`) turn those into graded targets.

Several video + song.json pairs can be picked at once in Add a song; they
pair by title (`titleKey` strips the NP###_ENG_ prefix). Her test pack:
~/nueava-data/yamaha/ipad-pack (7 accepted songs inside C4–C5).
Sheet marks: song notes may carry `dyn` (pp…ff) and `art` (staccato / legato)
from nueava-listen score mode (music-core 1.4.0 keeps them through
makeTake / songFromAnalysis). Her page draws them on the staff and grades
each note against its own mark (soft ≤ mp, loud ≥ f; staccato → sticky,
legato → smooth), falling back to the goal chips. Existing class songs were
tagged with nueava-listen `eval/add_marks.py`.

Her book pages (nueava-scan Read notes): nueava-scan `eval/export_book.mjs`
(branch feat/export-book) cleans each course page's last eval reading as the
app does, checks it against the hand-checked key and writes only exact pages
to ~/nueava-data/yamaha/book-pack (one MusicXML per page). Add a song's
MIDI / MusicXML option takes several files at once; songfile.js keeps
dynamics, staccato and slurs (→ note `dyn` / `art`). Her first right note
starts the beat when she didn't tap 🎹 Play first.

Testing with every song (19 Dec): `python3 tools/test-pack.py` serves this
checkout to the home Wi-Fi plus /_pack/ (default ~/nueava-data/yamaha/
ipad-pack + book-pack). `?pack=1` (never on github.io) imports each pack file
once (`AddSong.loadPack`, ids in `pitchTrainer_pack`) and lists every pack
song as titled tiles on her home. Course material never goes to Pages.
Codex layout review (19 Dec) fixes: no key scored during the count-in ("Wait
for Go!", then "Go!"), beat runs 4 grace beats then untimed; first run
spotlights 👂 → 🎤 → 🎹 with spoken cues (speechSynthesis); rests drawn and
bars from beat positions; guide plays staccato short and dynamics at level;
one big primary action at the end; phone hides the scenery on her page.
Child / parent view (19 Dec, Codex + parent agreed): her side shows one big
note to find, a pip per note (gold = found after a retry), stars and one big
next step. Hold 👪 (1.5 s) for the parent view: per-note beat / hold / loud-
soft detail, the summary line and the 🐘🐭🫧🐸 goal chips
(`pitchTrainer_parentView`).
Course videos + her book (19 Dec): pages ↔ videos were paired by the
printed page titles (nueava-listen `eval/match_course.py`'s DTW cost can't
rank pages: short pages "match" anything). `build_own_songs.py` with
~/nueava-data/yamaha/course-manifest.json → course-songs/: 4 of 13 pairs pass
score mode (4 songs); the other 9
videos play more than their page (whole-video DTW fails) and stay book-only.
Test pack ~/nueava-data/yamaha/course-pack = those 4 synced + 9 titled book
pages. Synced song → 👂 Hear plays that part of the class recording
(`hearRecording`); a score-mode song.json whose recording is in another key
(`score.shift`) is put back in the book's key (`recordingShift`) and Hear
uses the computer voice. `addsong.js` `fromAnalysis` is the one song.json
→ song path. loadPack drops songs whose file left the pack.
iPhone (19 Dec): upright (< 560 px keyboard) shows one octave from middle C
(8 keys ≈ 45 px) and slides to any note outside it (kb.setTarget scrolls);
short sheet, note circle beside the message, keys fill the rest. On its side
(max-height 500): no scenery or app header, sheet + circle side by side, all
15 keys below, title row leaves room for ⚙︎. Ligatures off on her pages (the
pixel font drew "fi" as one glyph).
Whole songs (19 Dec, parent's iPhone test): her page practises the whole
song in one run (notes outside C3–C5 move by octaves into it); the sheet
keeps ~5 notes across and rolls (`rollSheet`), a progress bar replaces the
pips past 12 notes. After a slip (retries, or off / past the beat) the beat
restarts from that note. 💡 toggle (`kidKeys.light`, default on) hides the
lit next key; the keyboard still slides to the note. iPhone keys are capped
at ~5× their width in height. Playwright's touch emulation (is_mobile +
touchscreen.tap) stalls 10–40 s per tap on this page — also on the previous
build — while desktop input and the parent's real iPhone don't: test with
mouse input at phone size.
Redesign + Taiko-style play (20 Dec): Codex redesigned her pages on branch
codex/kid-redesign (merged): home = this-week card + Class songs / My book
switch + a list with a picture per song; calmer palette; iPhone keys ~3.75×
their width; ≤ 3 stars at the end. Then, modelled on how 太鼓 plays (not its
look): a gold hit ring a third of the way into the sheet; while the beat runs
the beat clock moves the paper (`rollAt`, never more than ½ beat past her
note) so each note arrives at the ring on its beat; "Great! ★" (right first
time, on the beat) / "OK" pops at the ring (`kidCredit`), combo count from 3
Greats; a score gauge (Great 1, OK ½) with a goal mark at 70 % (`KID_GOAL`);
stars = 1 + (≥ goal) + (≥ 90 %).
Game feel (20 Dec, Codex animation pass on codex/kid-redesign, merged): the
hit ring pulses on each beat (stronger on 1) and flashes on a hit; Great
bursts sparks (3/5/7/9 by combo tiers 3, 6, 10), OK a ripple, a wrong key a
2 px nudge; combo punches in; gauge shine on first passing the goal;
count-in pops / "Go!" burst; finish stars land one by one, bunny hops at ≥ 2
stars; kid keys press 45 ms / release 105 ms. Transform/opacity only,
`animateKid()` (WAAPI) skips under prefers-reduced-motion. The ring is
centred on the staff's middle line and 96 units across so Do's ledger line
sits inside it.

piano.nueava.com (20 Dec): public, link-only (X-Robots-Tag noindex). Cloudflare
Worker with static assets only, `nueava-piano-site` (deploy/piano-site/:
build.sh copies the same public file list as tools/stage.sh into dist/,
git-ignored; `npx wrangler deploy --config deploy/piano-site/wrangler.toml`).
No course material is ever published; ?pack=1 only runs on localhost / private
LAN addresses.

## Kid check (20 Dec)

`python3 tools/kid-check.py [--url https://piano.nueava.com] [--out DIR --compare PREV_DIR]`
drives her page in Chrome + WebKit at iPad/iPhone sizes and exits 1 on a
behaviour regression: beat lights moving before Play, grand piano ready before
the first tap (no stand-in synth), count-in + Go! + rolling sheet, higher/lower
on a wrong key, marks kept on every note at the finish, stars, no page scroll,
no errors. Run it before saying a kid-mode change is done and after a deploy.
The unit tests and the Codex diff review don't see any of this.

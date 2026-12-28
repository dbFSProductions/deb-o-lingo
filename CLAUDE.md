# Deb-o-lingo — working notes

A personal Spanish (es-ES) pronunciation trainer for one specific beginner,
Deb: five-minute lessons, Duolingo-flavoured UI, real pronunciation scoring.
You hear a native model, record yourself, and the app shows where the two
differ. Not for release; the audience is exactly two people, on iPhones.

`README.md` is for the people using it. This file is for whoever works on it.
It is deliberately short: the rules, the map, and an index. The reasoning
behind every feature is in `notes/` — read the relevant file before changing
that feature.

---

## Rules

1. **The phone runs the GitHub Pages build of `main` and nothing else.**
   Deployment is Pages from `main`/`docs`. Work goes in through a pull request
   (use `.github/pull_request_template.md`); until it is on `main` nobody can
   try it.
2. **Bump both version strings on any change under `docs/`**: `VERSION` in
   `docs/js/version.js` (`vNN`) and in `docs/sw.js` (`debolingo-vNN`). Read
   `main`'s values when you merge and bump past them. A change that ships
   nothing to the phone (this file, `notes/`, `tools/`) needs no bump.
3. **Say the two version numbers** in the pull request and again when you
   report the work done — `js/version.js` first, then `sw.js`'s. Settings →
   *Version* (Running / Installed) is checked against them.
4. **A new file under `docs/js/` must be added to `SHELL` in `docs/sw.js`**,
   or the app breaks offline.
5. **Don't undo the service worker's two guards**: precaching with
   `cache: "reload"`, and network-first navigations. `notes/project.md`.
6. **`docs/js/content.js` is hand-written here** — no generator. **Phrase ids
   and story ids are stable** and referenced by saved data: never renumber,
   append. `notes/content.md`.
7. **There is no Worker in this repo.** Every AI call goes to the Worker in
   `dbFSProductions/listen-record-learn`, shared by three apps. It validates
   what it is sent: anything calling `/complete-card` sends `deck`,
   `languageCode` and `languageName`; anything built for `chatContext` needs
   `language` and `deck`. A feature that needs a new endpoint needs a change
   and a deploy over there first.
8. **No build step, no `package.json`, no dependencies in the repo.** Vanilla
   ES modules loaded by the browser. Tooling (Playwright, acorn, ESLint) is
   installed outside it.
9. **Never commit a key.** The Azure key and the assistant passcode live only
   in localStorage. Anything touching Azure or the Worker is tested against
   fakes — say so plainly when reporting.
10. **The three sister apps share one browser origin** (`github.io` paths, not
    subdomains). Storage keys, `DB_NAME` and the cache name are prefixed
    `debolingo`; never read or write another prefix.
11. **Run the checks before merging**: `tools/checks/run.sh`. Add to them when
    you add a feature.
12. **Report honestly.** "Passes headless against a fake" is not "works on the
    phone". Name what was not tried.

---

## The map

```
docs/                 The PWA. GitHub Pages serves this folder from main.
  index.html          The shell. All UI is rendered from JS into #view.
  app.css             The one stylesheet. Palette shared with the sister apps.
  sw.js               Service worker: precache list (SHELL) and VERSION.
  js/                 See the table below.
  vendor/             Azure Speech SDK, fonts. Vendored on purpose.
tools/checks/         Headless checks (Playwright). run.sh runs them all.
tools/split-app/      The script and config that split app.js at v62.
notes/                Why things are the way they are. Indexed below.
```

### `docs/js/`

`app.js` was one 5,900-line file until v61. It is now the entry point and one
module per page. Older notes that say "in app.js" mean one of these.

| file | what is in it |
|---|---|
| `app.js` | Entry point. Boot (loads every store), `render()` — the dispatcher that picks a page from `state` — `goHome()`, and the one delegated click listener on `#view`. |
| `core.js` | Shared by everything: `view`, `state`, `player`, `esc`, `toast`, sheets, `armDelete`, `sayAloud`, `noVoice`, `starButton`, `homeLink`, `stopEverything`, `normaliseSentence`, `reviewToday`, `PASS_GREAT` / `PASS_OK`, the icons and the parrot. **Imports no page module.** |
| `path.js` | The home tiles and the path: `renderPath(section)`, `TILE_UNITS`, `PRACTICE`, `SECTION_TITLES`, the generated units (Lo tuyo, Sobre mí, Your words), `pathUnits` / `unitsFor` / `allUnits`, `findLesson`. |
| `drill.js` | `startLesson`, `startPractice`, `startReview`, `loadPhrase`, `renderDrill`, level two, the past-tense gate, recording, the banner, `deletePhrase`, `renderComplete`. |
| `quiet.js` | Quiet mode: the type box and `checkTyped`, the marking of a typed answer. |
| `score.js` | After an attempt: the comparison, the score card, the waveform and pitch canvases. |
| `ask.js` | `cardChatPanel` (the ask box in the drill, the sheet and the Add review), `chatContext`, the kept notes. |
| `replies.js` | "What might they say back?": showing, fetching and keeping replies. |
| `pictures.js` | Keyword mnemonics: the picture block, the gender cue and field, drawings, the picture prompts, Imagine it again. |
| `add.js` | Add a word (`renderAddWord`) and Add a card (`renderAdd`). |
| `quick.js` | Quick: the ask box and the card it saves. |
| `phrases.js` | All Phrases, the phrase sheet (`showPhrase`), the editor (`editPhrase`) and its AI rebuild. |
| `prizes.js` | The study clock (`studyTick`, started at import), `checkAwards`, the celebration overlay, the Prizes page. |
| `match.js` | Match, the pairs game. |
| `build.js` | Build, the sentence game: frames from `FRAMES` (in `content.js`) filled with Palabras nouns, sentences from her cards, and *Now say it*. |
| `france.js` | France: the French phrases for the trip and their page. Standalone, fr-FR voice. |
| `story-page.js` | Stories: the list and a story with its questions. (The stories themselves are `STORIES` in `content.js`.) |
| `settings.js` | Settings, the version panel, the storage line. |
| `store.js` | All persisted data and its rules: `library`, `settings`, `progress`, `aboutMe`, `awards`, `stories`, `attemptScore`, `ASPECTS`, `genderOf`, review, IndexedDB. |
| `speech.js` | Azure synthesis and scoring, the browser-voice fallback. Same behaviour in all three apps. |
| `audio.js` | Recorder, Player, the speech detector, waveform and pitch analysis. **Verbatim copy in all three apps.** |
| `card-assistant.js` | The client for every Worker endpoint. |
| `content.js` | `COURSE` (units → lessons → phrases), `STORIES` and `FRAMES`. Hand-written. |
| `version.js` | `VERSION`. |

To find where something lives: `grep -n "function name" docs/js/*.js`.

---

## How the app is put together

- **One render loop.** `state` (in `core.js`) says where you are; `render()`
  (in `app.js`) reads it and calls one `renderX()`, which replaces
  `view.innerHTML` and wires its own listeners. To navigate: set `state`,
  call `render()`.
- **`state.tab`** is `learn`, `add`, `add-word`, `prizes`, `match`, `build`,
  `stories`, `france` or `settings` (there is no tab bar; the name is historical). Inside `learn`,
  **`state.stage`** is `path`, `drill` or `complete`, and
  **`state.section`** is which tile you are behind: `null` for home,
  `practice`, `words`, `phrases`, `quick`. `state.lesson` is the queue being
  drilled; `state.story` and `state.match` are a story and a round in play.
- **Tiles are a filter over one path renderer.** `renderPath(section)` draws
  home, Practice and Words; there is deliberately no second renderer.
- **Course content is code; what Deb does to it is data beside it**, keyed by
  phrase id: her own cards, overrides (a diff of edited fields), favourites,
  attempts, progress, notes, replies, the interview, awards, stories. Read a
  phrase through `library.decorate()` or her edit is invisible.
- **Cards made by features are ordinary cards** carrying a deck name
  (`ABOUT_DECK`, `QUICK_DECK`, `WORDS_DECK`). No flags, no special kinds.
- **Storage** is `localStorage` (`debolingo.*`) and IndexedDB for blobs
  (recordings, cached model audio, drawings). Export / import in Settings is
  the only backup: if you add a store, add it to both.

---

## Things that have already bitten — check these first

- **`hidden` loses to `display`.** An element whose CSS sets `display: flex`
  needs its own `[hidden] { display: none }` rule (the `.sheet` trap).
- **Never add a listener to `view` inside a render function.** `view` is never
  replaced, so it multiplies. Listeners go on elements the render just made,
  or in the one delegated listener in `app.js`.
- **The lesson queue holds decorated copies, not ids.** After
  `library.setReplies` / `keepNote` the caller assigns the result back onto
  the copy it holds; `setPicture` and `deletePhrase` reach the queue for the
  same reason.
- **Do not call `render()` to update something small in the drill.** It takes
  the attempt and the chat off the screen. Repaint the one element. A prize
  celebration is an overlay on `body` for the same reason.
- **A value another module must change goes on `state`.** An imported `let` is
  read-only; that is why the recorder is `state.recorder`.
- **`core.js` must not import a page module.** Page modules import each other
  and `app.js` freely (cycles are fine for functions called later), but a
  top-level `const` that needs another page module's `const` at load time
  throws "Cannot access before initialization". The smoke check catches it.
- **A field missing from `EDITABLE` in `store.js` is dropped on save without a
  word** when a course card is edited.
- **"Did the user write this?" cannot be answered by "is it non-empty"** on a
  field the app also writes to. Remember what the app wrote and compare.
- **Stale service worker.** "My change didn't apply" is nearly always this:
  both version strings bumped? The checks run with the worker blocked.
- **Anything added to the drill card must pick a side of the gate.** While a
  question stands (level two, quiet mode, the shape gate) nothing that gives
  the answer may show — Listen, the tip, notes, replies, the ask box.
- **iOS only.** Chromium is where the checks run, not where the app lives.
  Safari has no `SpeechRecognition`, may accept a browser-voice utterance and
  never say it, and may not encode WebP.
- **A DOM assertion proves a control exists; a screenshot proves it can be
  found; only exercising it proves it does anything.** Stub the Worker with
  `page.route` and press the button.

---

## Design decisions to keep

Each has a full argument in `notes/`. Do not reverse one without reading it.

- **The score is the whole phrase** (`attemptScore`): each word the mean of
  its *sounds*, the phrase the mean of its words (an omission is zero), and
  a melody under 60 takes a little off — it never adds. It was the weakest
  word until v76 (Deb was disheartened); v76's average of Azure's word
  scores let an English accent through (v77). Xerra keeps the weakest word.
  Pronunciation Pro alone reads Azure's blend, by request. `notes/drill.md`.
- **Nothing is locked.** Ticks and the streak record; they never gate.
- **Only spoken attempts count.** A typed go in quiet mode, a story and a
  round of Match write no attempt. Level two and Review are read off attempts.
- **Nothing demotes.** Review decides when a card comes round, never its level.
  A miss steps the interval back two rungs, not to the bottom, and a card
  missed three days running rests a week. `notes/review.md`.
- **Review never deals the same ten twice running**: a card shown and not
  said is put aside three days, and a session is topped up to ten.
- **Review varies the task, never the card's level**: as its level has it, by
  ear, or from a reply (`reviewTask` in `drill.js`). Only in Review.
- **Prizes are computed from what she did; only *when* is stored.**
- **The answer is withheld until you commit**: the Spanish at level two and in
  quiet mode, the sentence behind the shape gate, a story's English.
- **Big Worker outputs get their own endpoint.** `/complete-card` stays small
  and fast; replies, the interview, the batch of cards and the drawing are
  separate calls that can fail separately.
- **Nothing is drawn unasked.** Imagining the scene is the method.
- **Port the machinery between the forks, never the scenes or focusNotes** —
  they are aimed at one mouth and one life.
- **Check audio changes numerically**, on clips with a speech-like crest
  factor, never by recording in a quiet room. `notes/audio.md`.

---

## Running and checking

```bash
cd docs && python3 -m http.server 8765 --bind 127.0.0.1   # http://127.0.0.1:8765
tools/checks/run.sh            # every headless check; serves docs/ itself
tools/checks/run.sh smoke      # one of them
```

`tools/checks/` needs Playwright installed globally (it is not a repo
dependency); `run.sh` sets `NODE_PATH` to the global npm root.

- `smoke.js` walks every page — a lesson with a recording scored by a fake
  Azure, quiet mode, Words and Add a word, the shape gate, Quick,
  All Phrases and the editor, Add a card, Match, a story, Prizes, Settings —
  and fails on any console error. Run it after every change: a missing import
  shows up here.
- `review.js` covers Review: the ladder, the shuffled session, and the
  three ways a card is asked, with `Math.random` steered. `review-fresh.js`:
  cards put aside, and the top-up.
- `pitch-quiet.js`: a quiet take still draws the blue intonation line
  (a fake microphone playing a synthetic phrase).
- `phrase-score.js`: the phrase score's sums, the melody measure on
  synthetic tunes, and two goes in the drill with a synthetic model clip.
- `score-accents.js`: the score against real takes of eight phrases said
  three ways (best effort, guiri, impression), kept in `fixtures/`.
- `word-say.js`: the hear-one-word buttons under the dial and in a chip's
  box, pressed, against a fake synthesiser that logs what it said.
- `review-fixes.js`: the fixes from Xerra's reviews — the mic on a second
  tap, restore against the real storage quota, a refused save, the restore
  sheet, the cache filter.
- `codex-review.js`: Codex's review of that port — a backup names its app and
  a sister app's is refused, a take finished after Next stays with its card.
- `history-limit.js`: five goes a phrase, with the same level, Review and prizes as
  the whole history gives; a full phone rescued; refused deletes and restores.
- `leftover-audio.js`: a recording no go points at goes after thirty days, and
  not if its go comes back first.
- `take-order.js`: an older take finishing late leaves the newer on screen.
- `ui-refresh.js`: dark-mode lettering measured, the festive look starting and
  ending with the app left open, its ribbon, and nothing scrolling sideways.
- `drill-fixes.js`: the bugs from Xerra's December 2026 review that were here
  too — the Record button mid-take, silent goes, a full phone, sound after
  leaving a page, an English-only word.
- `build-say.js`: Build's card sentences (the pool, read by the app's own
  code) and Now say it, against the fake microphone and Azure.
- `mic-listen.js`: Listen refuses while the mic is open, in Build and the drill.
- `lib.js` has the helpers: `open()` (a fresh phone-sized page, service worker
  blocked, settings seeded under `debolingo.settings`), `stubWorker()` (answer
  the card assistant), `fakeAzure` (a stand-in Speech SDK), `toneWav()`,
  `tally()`.

**When you add or change a feature, add a check for it** as
`tools/checks/<feature>.js`. What older features were asserted on is in prose
in `notes/checks-history.md`; turn the relevant list into a script when you
next touch that feature.

A static check worth running after moving code between modules (ESLint
installed outside the repo): the `no-undef` rule over `docs/js` must report
nothing.

---

## The sister apps

`dbFSProductions/listen-record-learn` (Xerra, Catalan) came first and holds
the shared Worker; this app forked it; `mum-o-lingo` forked this. `audio.js`
is the same file in all three, `speech.js` the same behaviour, the palette the
same values. Xerra was split into modules at its v130, this app at v62; the
module lists differ because the pages do. `notes/project.md` has the lineage
and the deliberate divergences.

---

## Notes index

Read the file before changing the feature. Each is the history and reasoning
as it was written at the time, newest additions at the end.

| file | read it before touching |
|---|---|
| `notes/project.md` | Lineage, the two version strings, the service worker, what is not built, where the forks differ. |
| `notes/home-and-navigation.md` | The header, the eight tiles, the path, sections, list colours, page heads. |
| `notes/content.md` | `COURSE` and `STORIES`: ids, lesson size, focusNotes, the units. |
| `notes/data-and-editing.md` | The stores, overrides, `decorate()`, deleting, the editor and its AI rebuild. |
| `notes/drill.md` | The drill card, the ask panel and kept notes, the phrase score and its melody, level two, quiet mode. |
| `notes/grammar.md` | El pasado: the dot-or-line gate, its colours, its sentences. |
| `notes/vocab-pictures.md` | Palabras, Add a word, keyword pictures, drawings, gender, Imagine it again. |
| `notes/replies-and-add.md` | Replies, the composer, the Add review. |
| `notes/quick.md` | Quick, and what `/complete-card` must be sent. |
| `notes/about-me.md` | Sobre mí: the interview and its cards. |
| `notes/review.md` | Spaced repetition read off the attempts. |
| `notes/prizes-and-match.md` | The study clock, the challenges, the medals, Match, Build. |
| `notes/stories.md` | Stories: tiers, questions, what a read does and does not count for. |
| `notes/audio.md` | Listen's silent failures, the trim, playback levelling, crest factor. |
| `notes/france.md` | The French page: why it is apart from the course, the voice, offline. |
| `notes/checks-history.md` | What each feature was asserted on when it shipped. |

**Keep this file short.** When you finish a piece of work, add the reasoning
to the end of the right `notes/` file and, only if a rule, the map or the
state below changed, update this one.

---

## State

- **v90 / `debolingo-v90`** — `js/version.js` first, `sw.js` second.
- Home is the week strip, the Review strip and the France strip under it,
  then seven tiles:
  Practice, Words, Quick, Match, Stories, Build, All Phrases (across the foot); plus
  the streak and the cog.
- The course is fifteen units behind Practice, Palabras (twenty-four lessons,
  a hundred and twenty-one words) behind Words, and fifty-two stories in five tiers.
- Azure (key on the phone) does voices and scoring. The shared Worker does
  every AI call and the drawings.
- v62 was a refactor with no intended change in behaviour: `app.js` split
  into modules, checks added under `tools/checks/`, these notes reorganised.
- v66: Review asks each card one of three ways (as its level has it, by
  ear, or from one of its replies), a miss steps a card back two rungs
  rather than to one day, a card missed three days running rests a week,
  and the session is shuffled. Ported from Xerra's v131 and v133.
- v67: reviews fall due by calendar day (midnight of the last attempt's
  day plus the interval), not to the minute. From Xerra's v134.
- v68: a card shown in Review and not said (quiet mode, Next) is put aside
  three days instead of staying due, and a session is topped up to ten with
  met, then new cards. From Xerra's v135.
- v69: Build, the sentence game — seven frames filled with Palabras nouns,
  the article the decision. Review became a strip under the week; Build took
  its square. `notes/prizes-and-match.md`.
- v70: in Build each tile says itself when placed, a wrong Check leaves
  green / gold / red marks until a tile moves, and one hint line says why.
- v71: Build's hint names a wrong noun before a wrong article.
- v72: France — a strip under Review opening fourteen French phrases for
  a trip, tap to hear, nothing recorded or saved. `notes/france.md`.
- v73: the France strip hides itself after 2026-11-28 10:00 UTC
  (`FRANCE_UNTIL`); the page stays in the code.
- v74: Pilates — a unit of what the instructor says (El pilates, before
  El pasado), twenty body and mat words in Palabras, a Build frame
  (*Estira …*), and eight more Short stories. `notes/content.md`.
- v75: the blue intonation line draws on quiet takes — the pitch
  tracker's loudness gate is relative to the clip, not fixed. From Xerra's
  v152. `notes/audio.md`.
- v76: the score is the whole phrase — the words averaged, the melody (how
  her rise and fall follows the model's) a fifth. Level two and Review read
  it, bands unchanged. `notes/drill.md`.
- v77: each word is scored by its sounds, and the melody can only cost —
  tested against real takes in a guiri accent (`score-accents.js`). The
  weakest words under the dial, and every chip's sounds box, can be played
  on their own (and Slow), from Xerra. `notes/drill.md`.
- v79: from Xerra's code reviews (its v181–v182) — a second tap on Record no
  longer leaves the mic open; a backup is checked whole, Settings shows what
  a restore replaces, and one that fails part way is rolled back; a refused
  save is toasted; the service worker clears only `debolingo-*` caches. `notes/project.md`.
- v80: Codex's review of v79 — a backup says which app wrote it, and
  a sister app's (or fin·o·lingo's) is refused; an untagged one is accepted
  with a warning on the sheet. A take finished after Next is filed and
  scored against its own card. `notes/project.md`.
- v81: a take that finishes after a newer take has started is filed
  and scored but never replaces the newer one on screen (`takeSeq`).
  `notes/project.md`.
- v82: El pilates gains four lessons on the reformer, the chair and the
  springboard (`pilates-4` to `pilates-7`), and ten stories in Longer and
  Longer still (`historia-43` to `historia-52`). `notes/content.md`,
  `notes/stories.md`.
- v83: Build deals three of each round's six from her cards (Pilates
  included), and a solved sentence has *Now say it*: Listen, the mic, Yours,
  scored, chips that say their word, nothing filed. From Xerra's v167–v176.
  `notes/prizes-and-match.md`.
- v84: Codex on #76 — nothing plays the model into an open mic: Build's
  Listen and the drill's Listen and Slow are greyed and refuse while
  recording. `notes/project.md`.
- v85: Sobre mí removed — no square, no interview; the cards it wrote stay
  in All Phrases and Review, the `aboutMe` store stays in the backup.
  `notes/about-me.md`.
- v86: `about.js` deleted.
- v87: Warm Mediterranean & Tactile UI refresh (Plus Jakarta Sans + Fraunces
  vendored fonts, elevated cards, refined Review strip) plus auto-expiring
  seasonal festive overlay (Dec 15 – Jan 11: Navidad / Año Nuevo / Reyes, with
  Perico's golden Three Kings crown and `?festive=0 | xmas | newyear | kings`
  preview switches).
- v88: bugs shared with Xerra (its v189) — the Record button follows the
  recorder, a go Azure heard nothing in no longer counts (`scoringFailed`),
  sound asked for on a page you have left is dropped (`soundTicket`).
  `notes/drill.md`.
- v89: the newest five goes of each phrase are kept, older ones folded into
  `library.past` so levels, Review and the prizes don't change; a delete or a
  restore the phone refuses changes nothing (backup format 2). From Xerra's
  v190. `notes/project.md`.
- v90: recordings no go has pointed at for thirty days are deleted
  (`library.sweepRecordings`). From Xerra's v191. `notes/project.md`.
- Not built: "Say it your way", demotion, road mode. `notes/project.md`.

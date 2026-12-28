# The drill: the card, asking about it, scoring, level two, quiet mode

Moved word for word out of `CLAUDE.md` at v62, when `app.js` was split into
modules. It is the history and the reasoning as written at the time: where it
says "in app.js" it now means one of the modules listed in `CLAUDE.md`. Add
new reasoning at the end.

---

### The English was the half you had to hunt for

`.drill-translation` was 1rem against the word's 1.55rem, and a full shade
lighter. On a Words card — **Hoy** large, *today* small and grey underneath —
the half you are actually trying to learn was the half you had to look for.
Reported from the phone. It is 1.12rem and one step of weight up now, still
quieter than the word but no longer hiding under it.

## Asking about the card you are practising, and keeping the answer

Getting a card right and not knowing *why* it is right is where practice
stalls. So the lesson carries the same `cardChatPanel` the phrase sheet and the
Add tab use, at the bottom of the page, and an answer worth having can be kept
on the card.

- **Kept per answer, not per conversation.** A chat wanders; the one paragraph
  that explained why it's *me pone* is the part you want under the card next
  time. The button lives inside the answer bubble, and the question that drew
  it is stored with it — an answer with no question in front of it reads like a
  note someone else left.
- **Both halves pick their side of the level-two line, and they pick
  differently.** The printed notes are reference material: out while a question
  is standing *and* out while the meaning is hidden, because a note about a
  card quotes it and always explains it. The ask box shows nothing until you
  type, so it only goes out while the question is standing — but it does have
  to go, because the answer it fetches is built from the card and would
  otherwise be the way round the question.
- **Keeping a note repaints `#drill-notes` in place rather than
  re-rendering.** A `render()` in the drill takes the attempt you are looking
  at off the screen — and throws the conversation away with it.
- **The panel sees the replies, and that needed a Worker change.** They are
  printed under the card she is looking at, so "what does *marchando* mean?"
  is a question about this card — but `validateChat` built its `card` from
  five string fields and dropped everything else, so the tutor was answering
  with no idea what she was pointing at. `card.replies` is now accepted
  (optional, capped at `MAX_REPLIES`, sanitised like any other list) and the
  prompt says what they are. Additive: a card without them sends an empty list
  and the prompt omits the paragraph, so the old Worker and the new client are
  compatible in both directions and the deploy order doesn't matter.
- The sheet is where a note can be dropped again (*Forget this*). The lesson
  prints them and otherwise keeps out of the way.

## The score is your weakest word

*Replaced at v76 by the phrase score — see the end of this file. Kept as the
reasoning it was.*

Azure has no strictness setting worth having, and every number it returns is
an aggregate. `pronunciationScore` is the worst: for a read phrase in a locale
without prosody assessment — which is every locale but en-US, so es-ES too —
it is `0.6·s0 + 0.2·s1 + 0.2·s2` over accuracy, fluency and completeness
sorted lowest first, and completeness is 100 whenever you say all the words
while fluency on a five-word phrase is nearly always 95+. Two of the three
slots are pinned near the top. `accuracyScore` is a mean over the phrase, so
four good words carry a mangled fifth.

So `attemptScore()` in store.js returns **the lowest word score in the
attempt**, with an `Omission` counting as zero — not saying a word is the
worst way of saying it. The doorman doesn't average Deb; he hears the word she
got wrong. Word detail has been stored on every scored attempt since the first
version, so this reads back over the whole history with no migration; the
aggregates are the fallback for an attempt that somehow has none.

**Know what the bands now mean before you touch them.** `PASS_GREAT` (90) means
*every word in the phrase* cleared 90, and `RECALL_PASS` (75) in store.js means
every word cleared 75, four times over, before a card goes to level two. That is
meant to be hard, and it is a real change in difficulty rather than a bug fix —
the old numbers were 80/60 over Azure's blend, which is roughly 72/50 of actual
worst-word. All four aggregates stay on the card as sub-scores (Azure's own
blend included, labelled), and the card names the weakest word so the dial
points at the chip that earned it.

One thing deliberately left alone: `progress.lessons[].best` still holds
averages recorded under the old scale, so a lesson's stored best can read
higher than anything Deb could score today. Migrating them would mean
inventing numbers; they age out as she repeats lessons.

Xerra scores Catalan through the same call with the same function and the same
constants. Keep them in step.

## Level two: drilling from memory

A card is read aloud until `library.goodAttempts()` reaches `RECALL_AFTER` (4),
then `library.recallReady()` flips it to a memory question: the drill prints
the *English* where the Spanish normally goes and withholds three things, all
of which would answer it — the Spanish text, the `focusNote`, and the
Listen/Slow buttons (the model audio says it out loud). **If you add anything
to the drill card, decide which side of that line it falls on.**

Three flags in `state` carry it: `recall` (this card is a question), `revealed`
(the answer is on screen — always true at level one) and `peeked` (Show me was
used rather than remembering). Recording reveals; so does Show me. Attempts now
carry `mode` — `"listen"`, `"recall"` or `"recall-shown"`. Older attempts have
no `mode`, which reads as `"listen"`, because that is what they were.

An attempt counts toward the four if it scored a pass **or wasn't scored at
all** — with no Azure key there is no score to judge by, and the alternative is
that nothing ever leaves level one on the degraded path.

Deliberately *not* done: peeking doesn't demote a card, and nothing ever comes
back down. Spaced repetition is built now — see *Review* below — and it is a
decay rule read off the attempts, not a special case bolted onto this: it
decides *when* a card comes round, never which level it is at.

Xerra has the same feature in the same shape — same constants, same flags, same
`mode` values. Keep them in step.

## Quiet mode: the lesson with the speaking taken off it

Ported from Xerra, where it is road mode's mirror; this fork has no road mode,
so it is one flag and nothing to be mutually exclusive with. For a train, a
waiting room, a house with someone asleep in it: everything you can read stays,
and the record button is replaced by a box you write the answer into.

- **One flag, read in one place.** `quietNow()` in app.js is
  `settings.quietMode`, and `renderDrill` reads it; there is deliberately no
  second renderer, because the first thing a copy would drift on is the
  level-two gates. The switch is the **Quiet** pill in the lesson bar
  (`.mode-toggle.quiet-toggle`, between the bar and EDIT, on the gate screen
  too so it never jumps) and `#s-quiet` in Settings; both write the setting.
- **It makes *every* card a question, and that is the whole of what it adds
  to the level-two machinery.** Typing a phrase that is printed on the screen
  is copying, so the Spanish is withheld at level one too. `typing` is
  `quiet && !state.typed && !state.attempt`, `questioned` is `asking ||
  typing`, and everything that waited for a level-two answer — the tip, the
  aspect note, the picture's third position, the replies, the notes, the
  chat panel — waits for a typed one through that one flag.
- **Level two still withholds Listen; level one doesn't.** At level one she
  may hear it before she writes, which is what makes the same box dictation
  as well as recall — there is deliberately no setting choosing between them.
  At level two the model audio is the answer, so Show me plays it and keeps
  the box: she writes what she heard, and *Shown, not remembered* prints
  once she has.
- **Nothing a typed go produces is persisted.** No attempt, no tally, nothing
  in export/import. `goodAttempts` counts an *unscored* attempt as good —
  the no-Azure path — so a typed go filed as an attempt would push a card to
  level two after four quiet sessions in which she never said it, and would
  land in the review schedule besides. The verdict says so out loud, and
  Next files the card as skipped exactly as it always has.
- **The mark is which word, not a percentage.** `checkTyped` is the whole of
  it: `typedWords` keeps accents in `norm` and folds them in `bare` —
  `normaliseSentence` can't be the first pass here, since it folds accents
  itself — and `alignWords` is a weighted LCS so a missed word doesn't mark
  every word after it wrong. Four verdicts, worst wins: **wrong** (struck
  through, *Left out: …*), **close** (`closeEnough`: within one edit from
  four letters, two from eight, swaps allowed; dotted amber with the right
  spelling under it), **accents** (wavy amber; right, mind the accents) and
  **right**. `ñ` folds like an accent — it is the same long-press on the
  keyboard, so `ano` for `año` is marked and forgiven rather than struck.
- **`autocorrect` and `spellcheck` are off, and are not decoration.** iOS
  corrects her Spanish for her; `lang="es-ES"` so the keyboard and its
  dictation key are in the right language.
- **EDIT stays through the question**, because it is the lesson's only way
  into the editor and the editor is where Delete lives — Xerra lost the
  delete off every card in the mode by hiding it. The shape gate still comes
  first, and its `.aspect-why` waits behind the typed question.
- **Every verdict ends in *Write it again***, and Show me in *Now write it
  from memory*: `#quiet-again` clears `state.typed` (and `revealed` at level
  two, so the audio is withheld again) and leaves `peeked` alone.
- **Teal**, the one strong colour not already doing a job in the lesson;
  purple had to be left alone beside the purple Level 2 badge. `--teal` and
  `--teal-dark` are Xerra's values and the palettes are back in step on it.
  `.typed-word.ok` is `--green-dark` in the light theme and `--ok-ink` in
  the dark one, since green-dark vanishes on the dark surface.

Worth asserting, with `quietMode: true` planted: the lesson has
`#quiet-input`, `#quiet-check`, `#listen`, `.drill-text.recall-prompt` and
`#drill-edit` and no `#record` or `.focus-note`; the box carries
`autocorrect="off"`, `spellcheck="false"` and `lang="es-ES"`; an empty Check
is refused; the exact text paints `.quiet-verdict.right` and puts the Spanish
and the tip back; `#quiet-again` empties the box and withholds the phrase
again; Enter checks; the text without accents paints `.accents` with one
`.typed-word.accent` and nothing struck; one letter off paints `.close` with
the right spelling in `.typed-fixes` and no *Left out*; a dropped word paints
`.wrong` naming it; `#quiet-show` prints no verdict; `debolingo.attempts` is
the same length throughout; `#quiet-toggle` puts `#record` back and writes
the setting; at level two `#show-me` stands with no `#listen`, writing it
prints no *Shown, not remembered*, and Show me keeps the box and brings
Listen back; on `pasado-1` the gate comes first and `.aspect-why` waits for
the answer.

---

## The phrase score: words averaged, melody a fifth (v76)

The weakest-word score above was right about Azure and wrong for Deb. One
stubborn sound failed a whole card every time, the dial sat in the 60s and
70s while most of what she said was good, and she was getting disheartened.
Asked for: *"something more reflective of how she is doing with the whole
phrase — good words and good intonation all count."* Xerra keeps the weakest
word; this is Deb-o-lingo's own.

`attemptScore` in store.js is now `0.8 · words + 0.2 · melody`:

- **words** (`wordsScore`) — the mean of Azure's per-word accuracy, a word
  marked `Omission` counting zero. A mangled word in five costs a fifth of its
  shortfall, not the whole card. Azure's aggregates are still the fallback for
  an attempt with no words.
- **melody** (`attempt.intonation`, from `intonationScore` in score.js) — how
  closely her pitch line follows the model's. Computed once, when the attempt
  is scored, against the model clip she heard, and stored on the attempt. Null
  when either clip has too little voiced sound or there was no model clip (the
  phone's own voice cannot be analysed); the score is then the words alone.
  Every attempt before v76 has no melody and is read on its words.

The bands did not move: 90 / 75 (`PASS_GREAT` / `PASS_OK`, `RECALL_PASS`).
The user chose that Level two and Review read the new score too, so the
whole history was re-read the kinder way on the day it shipped: some cards
will have reached Level two at once, and fewer days count as misses.

**How the melody is measured.** Each contour in semitones from its own
speaker's median (a higher or lower voice is not marked down); single-frame
spikes more than 3 st from both neighbours and anything beyond 8 st from the
median dropped (the tracker throws octave errors at syllable edges, +17 st on
the synthetic phrase, and one swamped the correlation: a monotone scored 100
before this); each cut to its first-to-last voiced frame (so a late start does
not shift her line); both stretched to 60 points; Pearson correlation over the
points where both are voiced, at least 12. r ≥ 0.8 is 100, r ≤ 0 is 0, linear
between. Shape, not size: a smaller swing than a native's is not wrong for a
beginner. The Intonation panel draws the two lines aligned the same way, so
what she sees is what is scored.

Calibrated on the synthetic statement (F0 110 → 150 → 95 Hz) against itself
in other forms:

| her take | melody |
|---|---|
| same tune, 5× quieter | 100 |
| voice 1.4× higher | 100 |
| 30% slower | 100 |
| starts 0.6 s late | 100 |
| half the swing | 100 |
| monotone (± 3% jitter) | 0 |
| upside down | 0 |
| rises at the end, like a question | 55 |
| falls steadily throughout | 73 |

It is rough: a pitch tracker on a phone recording, no syllable alignment, and
never tried on a real voice. Hence a fifth and not more. If it misjudges her,
`INTONATION_FULL` (0.8) is the lever, then `WORDS_WEIGHT`.

**The card.** Under the dial: *Words* and *Melody*, then Azure's sub-scores.
The weakest word is named only when it is under 90, as the one to work on.
When the words are at 90+ and the melody under 75, the verdict says to copy
the tune rather than pointing at words that are already green. The *¡Bien!*
banner no longer says "the tinted words".

Pronunciation Pro still reads Azure's blend; nothing about it changed.
`tools/checks/phrase-score.js` covers the sums, the calibration above and two
goes through the drill with a synthetic model clip.

---

## Hear one word (v77, from Xerra)

Asked for from the phone, because fin·o·lingo has it: the words that marked
her down can be played on their own. Under the dial, the weakest word (or
words) gets a play button beside its name; tapping a chip opens its sounds
box with a play button and *Slow* (at `settings.slowRate`), whether or not
Azure gave the word any sounds.

The word is synthesised on its own through `sayAloud` (which now takes an
optional `{ rate }`), not cut out of the model clip — Azure's word timings
are for her recording, not the model's — and cached like any line, so a
second tap is free. A word said alone is its full form, a touch fuller than
inside the sentence. Trailing punctuation is stripped before it is said.

Which words are named came over from Xerra with it: only a word under 90
(`PASS_GREAT`) is named at all, every word on the lowest score is named
rather than the first of them, and none when more than three tie — the
whole phrase is then the finding.

Also: `intonationScore` now returns null, not 0, when the model's own line
is flat — there is nothing to copy, so it is no reading, and the score is the
words alone. (A real voice is never flat; the checks' tone model was.)

`tools/checks/word-say.js` presses the buttons against a fake Azure that
writes down what it was asked to synthesise and spies on playback rate.

---

## The phrase score, made honest: words by their sounds, melody only costs (v77)

Within an hour of v76 reaching the phone: *"I can now say a phrase in a
really bad English guiri accent and still get 94."* The tester then said
eight café phrases three ways each — as well as they could, in a UK guiri
accent, and as an Englishman doing an American doing bad Spanish (*"Yow,
tangow uno problemowww"*) — and sent the export. What it showed:

- **Azure's word score is far kinder than the sounds inside it.** In the
  guiri *Un vaso de agua, por favor* the words scored 96, 94, 94, 98, 100,
  98; the sounds in them included 28, 32, 11, 40, 46 and 31. Averaging word
  scores (v76) hides an accent almost entirely.
- **The melody was too noisy to give points.** Best-effort takes read
  49–100, guiri takes 0–100, and a take Azure heard nothing in read 100 —
  twenty free points for silence.

So `attemptScore` is now: each word the mean of its sounds (`wordScore`;
Azure's word score only when it gave no sounds; omitted 0; inserted words
left out, since they are not in the card); the phrase the mean of its words;
less `0.2 × (60 − melody)` when the melody is under `MELODY_FREE` (60) and
Azure heard at least one word. A melody can cost at most twelve and never
adds. Chips are coloured, and the weakest word chosen, by `wordScore` too,
so a chip no longer shows green over red sounds.

The takes, scored each way (the first take of each phrase was the best
effort, the second the guiri, the third the impression):

| | best effort | UK guiri | American impression |
|---|---|---|---|
| v76: Azure words 0.8 + melody 0.2 | 85–100, mean 94 | 33–91, mean 73 | 0–83, mean 44 |
| sounds only | 72–100, mean 92 | 12–80, mean 60 | 0–79, mean 46 |
| sounds 0.8 + melody 0.2 | 73–100, mean 91 | 24–72, mean 58 | 0–76, mean 43 |
| **sounds, melody costs under 60 (shipped)** | **72–100, mean 92** | **12–73, mean 57** | **0–79, mean 41** |

Every guiri take is now under 75, which is a miss in Review and does not
count towards Level two, and on every phrase the best effort beats both
accents. The impression's 79 is *Me cobra, por favor*, short enough that
little can go wrong. The best efforts under 85 (*Una copa de vino tinto* 72,
*Un cortado* 83) were marked down on real sounds — `vino` 34, 86, 46, 25.

The scores themselves (no audio, no transcripts) are kept as
`tools/checks/fixtures/accent-takes.json`, and `tools/checks/score-accents.js`
holds the score to them: best efforts average 88+, none under 70; every
guiri take under 75, averaging 65 or less; the impression 50 or less; best
effort above both accents on every phrase; silence 0. Change the score and
that check says whether it still tells an accent from an effort.

One speaker, one phone, one evening, and the "best effort" is an English
speaker's — Deb's own best will sit wherever it sits. The whole history is
re-read this way, so some cards that crossed into Level two on v76's kinder
numbers will need their good goes again.

## The Record button, silent goes, and sounds that follow you (v88)

Xerra's December 2026 code review (its v189) found bugs in code this app
shares. The ones that were here too, and what was done:

- **The Record button went out while still recording** if the card was
  repainted mid-take (the last go's score landing, or the model's voice). The
  button and its line are now looked up each time they are written to
  (`paintRecord`), and `renderDrill` paints them from the recorder.
- **A go the phone couldn't store hung on "Working on it…"**. It is now shown,
  scored and filed, and a toast says the audio wasn't kept. A write the
  browser *aborts* with no error is caught too (`idbPut`'s `onabort`).
- **A go Azure heard nothing in counted as a good one**. It is still filed,
  marked `scoringFailed`, but no longer moves level two or Review.
  A go that couldn't be scored for any other reason (no key, no signal) counts
  as before.
  "Heard nothing" is kept by recording (`scoring.heardNothing`), not in one
  flag: with two goes being scored at once, one read the other's answer.
- **Quiet mode wiped what you were typing** when the model's voice arrived.
  Only the line under Listen is repainted now, and a half-written answer also
  survives the picture hint. Turning quiet mode on mid-take stops the take,
  and gives Listen and Slow back.
- **A card missed in Review could vanish for three days**: editing it shows it
  again, and showing puts a card aside. Not if it has had a go today.
- **Listen carried on after you left the page.** `soundTicket` in `core.js`: a
  sound asked for on one page is dropped if you have moved on or stopped it
  before it arrives. `Player.playToken` does the same while a clip is being
  levelled (`audio.js`, still identical in the three sister apps).
- **"No sound came out" for a voice you had cut off**: `browserSpeech.stop()`
  now cancels that warning too, and an error the phone sends a voice because
  it was cut off is no longer taken for silence.
- **Save and practise now with only the English** threw you off the page with
  "Nothing to practise yet". Now nothing is saved, what is typed stays, and it
  says what is missing (or to keep just the English with the other button).

Not here: Xerra's chat, reader, books and Castells bugs (no such pages), the
one-tap delete of a card (deletes already ask twice) and the empty drill with no way out
(an empty lesson already goes back to the path). `tools/checks/drill-fixes.js`.

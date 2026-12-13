// Build, the sentence game: an English prompt, a tray of Spanish tiles, put them in order.

import { COURSE, FRAMES } from "./content.js";
import { library, settings, awards, genderOf, attemptScore, wordScore, WORDS_DECK } from "./store.js";
import {
  PASS_GREAT, PLAY_SVG, esc, homeLink, normaliseSentence, player, sayAloud, scoreClass, scoreColour, shuffle, state,
  stopEverything, toast, view,
} from "./core.js";
import { render } from "./app.js";
import { checkAwards } from "./prizes.js";
import { Recorder } from "./audio.js";
import { scoring } from "./speech.js";

/* Asked for as a game that gets her "to combine words and build sentences":
   her Palabras words were coming on, her sentences were not. Match trains
   recognising a word; this trains the step after it, going from a meaning to
   Spanish in the right order.

   A sentence is a frame from FRAMES (content.js) with one of her nouns in the
   gap. The frame's chunks are one tile each ("me pone", "por favor") because a
   frame is learnt as a unit; the article and the noun are two, because el or
   la — un or una, al or a la — is the one real decision in the sentence. The
   tray carries three tiles too many: the article of the other gender, another
   noun the frame takes, and another frame's opening. Punctuation and capitals
   are off the tiles — "¿Me" would say where it goes — and on the finished
   line.

   Tap a tray tile to place it (it says itself), tap a placed one to send it
   back; no dragging. Check commits. A wrong Check counts a miss, marks every
   placed tile right / wrong place / doesn't belong until a tile moves, and
   gives one line saying why (`hintFor`); two misses offer Show me, which
   counts as one more. A right one is said aloud (Azure only, as in Match)
   and the line shows in full.

   Nothing here writes an attempt: a built sentence is not a card, and level
   two and Review are read off attempts by phrase id. It counts study time
   while a round is open, and a lifetime tally in `awards.build`. */

export const BUILD_ROUND = 6;
const DECOYS = 3;

const ARTICLES = {
  indef: { m: "un", f: "una" },
  def: { m: "el", f: "la" },
  a: { m: "al", f: "a la" },
};

/* One of her words as a frame needs it, read through the library so her edit
   shows. Null for a word that is gone, or no longer starts with el / la — the
   article rule has nothing to work from — or is one of the el-but-feminine
   nouns (el agua), where un / al would be wrong. */
export function nounFor(frame, id) {
  const phrase = library.phraseById(id);
  if (!phrase) return null;
  const words = phrase.text.trim().split(/\s+/);
  const article = words[0]?.toLowerCase();
  const gender = genderOf(phrase);
  if (!["el", "la"].includes(article) || words.length < 2 || !gender) return null;
  if ((article === "el") !== (gender === "m")) return null;
  const english =
    frame.english?.[id] ??
    String(phrase.translation ?? "")
      .replace(/\([^)]*\)/g, " ")
      .split(/[,;]/)[0]
      .replace(/^\s*the\s+/i, "")
      .replace(/\s+/g, " ")
      .trim();
  if (!english) return null;
  return { id, noun: words.slice(1).join(" "), gender, english };
}

const capFirst = (line) => line.replace(/^([¿¡]?)(\p{L})/u, (m, mark, letter) => mark + letter.toUpperCase());

/** A frame and a noun made into one question: its answer tiles, its decoys, its two lines. */
export function makeSentence(frame, word) {
  const articles = ARTICLES[frame.article];
  const article = articles[word.gender];
  const wrong = articles[word.gender === "m" ? "f" : "m"];
  const answer = frame.tiles.flatMap((t) => (t === "{np}" ? [article, word.noun] : [t]));
  const np =
    frame.article === "indef"
      ? `${/^[aeiou]/i.test(word.english) ? "an" : "a"} ${word.english}`
      : `the ${word.english}`;
  const taken = new Set(answer);
  const decoys = [];
  /* What each decoy is, so a hint can say why it doesn't belong. */
  const decoyOf = {};
  const offer = (text, why) => {
    if (text && !taken.has(text) && decoys.length < DECOYS) {
      taken.add(text);
      decoys.push(text);
      decoyOf[text] = why;
    }
  };
  offer(wrong, { kind: "article" });
  for (const id of shuffle([...frame.nouns])) {
    const other = id === word.id ? null : nounFor(frame, id);
    if (other && other.noun !== word.noun) {
      offer(other.noun, { kind: "noun", english: other.english });
      break;
    }
  }
  for (const other of shuffle(FRAMES.filter((f) => f.id !== frame.id))) {
    offer(other.tiles[0], { kind: "opener", english: other.gist ?? "" });
    if (decoys.length >= DECOYS) break;
  }
  return {
    frameId: frame.id,
    nounId: word.id,
    rule: frame.article,
    article,
    wrong,
    noun: word.noun,
    gender: word.gender,
    english: word.english,
    decoyOf,
    answer,
    tiles: shuffle([...answer, ...decoys]).map((text, i) => ({ i, text })),
    es: capFirst(frame.es.replace("{np}", `${article} ${word.noun}`)),
    en: capFirst(frame.en.replace("{np}", np).replace("{noun}", word.english)),
  };
}

// ------------------------------------------------------------ deck sentences

/* v83: half a round comes from the course and her own cards — asked for as
   "add sentences from the deck (including Pilates ones) to the build game",
   after Xerra's v167 did the same. Any drillable card with an English and
   three to seven words is a sentence: its words are the tiles, its English
   the prompt, and three words from other such cards the decoys. The
   Palabras words and her own Words cards are left out (they are words, and
   "el vaso de agua" is not a sentence to build), and so are cards with
   digits, quotes, brackets or a slash, whose tiles would not be words.
   Nothing about the card is changed, and building it writes no attempt;
   saying it (below) is scored and not filed either. */
const MIN_WORDS = 3;
const MAX_WORDS = 7;
const LEAD = /^[¿¡"«“‘(]+/;
const TRAIL = /[.,!?;:…»"”’)]+$/;

const wordsOf = (text) =>
  String(text ?? "")
    .split(/\s+/)
    .map((w) => w.replace(LEAD, "").replace(TRAIL, ""))
    .filter((w) => /\p{L}/u.test(w));

/** What a card's English says, without the notes in brackets. */
const promptOf = (translation) => String(translation ?? "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();

/* Which unit a course card is in, for "From El pilates" on the solved line. */
const UNIT_OF = new Map(COURSE.flatMap((u) => u.lessons.flatMap((l) => l.phrases.map((p) => [p.id, u]))));

/** The cards that can be built as a sentence. */
export function deckPool() {
  return library.drillable().filter((p) => {
    if (UNIT_OF.get(p.id)?.id === "palabras" || p.deck === WORDS_DECK) return false;
    const text = p.text.trim();
    if (/[\d"«»“”()\/\n]/.test(text)) return false;
    const english = promptOf(p.translation);
    if (!english || english.length > 90) return false;
    const n = wordsOf(text).length;
    return n >= MIN_WORDS && n <= MAX_WORDS;
  });
}

/* The first word loses its capital on its tile — a capital would say where it
   goes — unless the pool shows it capitalised mid-sentence (a name: Deb,
   Lucía, Barcelona). */
function namesIn(pool) {
  const names = new Set();
  for (const p of pool) for (const w of wordsOf(p.text).slice(1)) if (/^\p{Lu}/u.test(w)) names.add(w);
  return names;
}

/** A card made into one question, in the frames' shape. */
export function makeDeckSentence(phrase, pool, names = namesIn(pool)) {
  const answer = wordsOf(phrase.text);
  if (!names.has(answer[0])) answer[0] = answer[0].charAt(0).toLowerCase() + answer[0].slice(1);
  /* Compared as the Check compares — accents and case off — so a decoy can
     never be a word the sentence already has (está / esta). */
  const taken = new Set(answer.map(normaliseSentence));
  const decoys = [];
  const decoyOf = {};
  for (const other of shuffle(pool.filter((p) => p.id !== phrase.id))) {
    if (decoys.length >= DECOYS) break;
    const word = shuffle(wordsOf(other.text).slice(1))[0];
    if (!word || taken.has(normaliseSentence(word))) continue;
    taken.add(normaliseSentence(word));
    decoys.push(word);
    decoyOf[word] = { kind: "sentence" };
  }
  return {
    phraseId: phrase.id,
    from: UNIT_OF.get(phrase.id)?.title ?? phrase.deck ?? "",
    decoyOf,
    answer,
    tiles: shuffle([...answer, ...decoys]).map((text, i) => ({ i, text })),
    es: phrase.text.trim(),
    en: capFirst(promptOf(phrase.translation)),
  };
}

/* How many of a round are her cards: half, so the article drill stays in
   every round. */
const FROM_DECKS = 3;

/* Six sentences: three from the cards and three from the frames — a
   different frame each where it can be and never the same noun twice, so
   one word doesn't carry the round. */
export function dealRound() {
  const pool = deckPool();
  const names = namesIn(pool);
  const deckItems = shuffle([...pool]).slice(0, FROM_DECKS).map((p) => makeDeckSentence(p, pool, names));
  return shuffle([...frameRound(BUILD_ROUND - deckItems.length), ...deckItems]);
}

function frameRound(size) {
  const frames = shuffle([...FRAMES]);
  const options = frames.map((frame) => ({
    frame,
    words: shuffle(frame.nouns.map((id) => nounFor(frame, id)).filter(Boolean)),
  }));
  const used = new Set();
  const round = [];
  while (round.length < size) {
    let added = false;
    for (const { frame, words } of options) {
      if (round.length >= size) break;
      const word = words.find((w) => !used.has(w.id));
      if (!word) continue;
      used.add(word.id);
      round.push(makeSentence(frame, word));
      added = true;
    }
    if (!added) break;
  }
  return round;
}

export function startBuild() {
  stopEverything();
  const items = dealRound();
  state.build = {
    items,
    index: 0,
    placed: [],
    tries: 0,
    solved: false,
    shown: false,
    marks: null, // what the last Check found, slot by slot — see marksFor
    hint: null, // the one line under the sentence saying why
    slipped: false, // the wrong article was on the line at a Check: say why when solved
    take: null, // her last go at saying the built sentence: { blob, scored }
    hearing: false, // a take is being stopped or scored
    sayNote: null, // the line under the mic, when it has something to say
    misses: 0,
    startedAt: Date.now(),
    finishedAt: null,
  };
  state.tab = "build";
  render();
}

export function renderBuild() {
  const game = state.build;
  if (!game) {
    state.tab = "learn";
    return render();
  }
  view.innerHTML = `
    <header class="home-head section-head">
      <div class="wordmark">Build</div>
      ${homeLink()}
    </header>
    <p class="muted section-intro">Put the Spanish together. Tap a word to place it, tap it again to take it back — and watch your el and la. Then say it.</p>
    <div class="match-bar">
      <span><strong id="build-count">${Math.min(game.index + 1, game.items.length)}</strong> of ${game.items.length}</span>
      <span>misses <strong id="build-misses">${game.misses}</strong></span>
      <span>total <strong id="build-total">${awards.build.total}</strong></span>
    </div>
    <div id="build-card"></div>`;
  if (!game.items.length) {
    document.getElementById("build-card").innerHTML = `<div class="card"><p>No sentences to build — the words they need have all been edited or deleted.</p></div>`;
    return;
  }
  paintBuild();
}

/* What a Check found, slot by slot, kept on `game.marks` so a repaint keeps
   it, and cleared the moment she moves a tile — a half-updated set of marks
   would lie. Each has a glyph as well as a colour (CSS), so it never rests
   on colour alone:
     ok     the right word in the right place          green ✓
     place  in the sentence, but not here              amber ↔
     out    not in this sentence at all                red ✕, struck through
   Marking a slot right does not give the answer away: she has committed and
   paid a miss, and nothing in the tray is marked. */
export function marksFor(item, placed) {
  return placed.map((text, slot) =>
    text === item.answer[slot] ? "ok" : item.answer.includes(text) ? "place" : "out"
  );
}

const em = (text) => `<em lang="es-ES">${esc(text)}</em>`;
const strong = (text) => `<strong lang="es-ES">${esc(text)}</strong>`;

/* Why the article is what it is, in one line — the point of the game. */
function articleReason(item) {
  const kind = item.gender === "m" ? "an <strong>el</strong> word" : "a <strong>la</strong> word";
  if (item.rule === "indef") return `${em(item.noun)} is ${kind} — so ${strong(item.article)}, not ${esc(item.wrong)}.`;
  if (item.rule === "a" && item.gender === "m") return `${em(item.noun)} is ${kind}, and a + el squeezes into ${strong("al")}.`;
  if (item.rule === "a") return `${em(item.noun)} is ${kind} — ${strong("a la")}, not al.`;
  return `${em(item.noun)} is ${kind} — ${strong(`${item.article} ${item.noun}`)}.`;
}

/* One hint after a wrong Check, the most useful that applies — several at
   once is a lecture. The wrong noun first: the article hangs on the noun, so
   until the noun is right a hint about its article is about the wrong word —
   asked for in those words, "show that the noun needs correction first and
   then correct the article" (v71; v70 had the article first). Then the wrong
   article, because el or la is what the game is for; then an opening from
   another sentence; then a gap; then the order, which gets more specific on
   the second miss. Written here, never asked of the Worker: one line,
   instant, and read before it shipped. */
export function hintFor(item, placed, tries) {
  const stray = (kind) => placed.find((text) => item.decoyOf[text]?.kind === kind);
  const noun = stray("noun");
  if (noun) return `${em(noun)} is the ${esc(item.decoyOf[noun].english)} — this one wants the ${esc(item.english)}.`;
  if (placed.includes(item.wrong)) return articleReason(item);
  const other = stray("sentence");
  if (other) return `${em(other)} is from another sentence — not this one.`;
  const opener = stray("opener");
  if (opener) return `${em(opener)} is “${esc(item.decoyOf[opener].english)}” — this sentence starts another way.`;
  const short = item.answer.length - placed.length;
  if (short > 0) {
    return short === 1
      ? "One word short — there's still one in the tray for this."
      : `${short} words short — they're still in the tray.`;
  }
  const at = (text) => placed.indexOf(text);
  if (at(item.noun) !== -1 && at(item.noun) < at(item.article)) {
    return `The little word goes first: ${strong(`${item.article} ${item.noun}`)}.`;
  }
  if (tries < 2) return "All the right words — just the order.";
  return `Right words. Start with ${strong(item.answer[0])}.`;
}

/* Everything on the page that changes, repainted on its own — never through
   render(), which would jump the page and cut off the sentence being said. */
function paintBuild() {
  const game = state.build;
  const host = document.getElementById("build-card");
  if (!game || !host) return;
  const count = document.getElementById("build-count");
  const misses = document.getElementById("build-misses");
  if (count) count.textContent = Math.min(game.index + 1, game.items.length);
  if (misses) misses.textContent = game.misses;
  const total = document.getElementById("build-total");
  if (total) total.textContent = awards.build.total;
  if (game.finishedAt) return paintBuildDone(host);

  const item = game.items[game.index];
  const tile = (t, where, mark = "") =>
    `<button class="build-tile ${mark ? `mark-${mark}` : ""}" data-tile="${t.i}" data-where="${where}" lang="es-ES">${esc(t.text)}</button>`;
  const placed = game.placed.map((i) => item.tiles[i]);
  const verdict = game.shown ? "That's how it goes." : game.tries ? "¡Eso es! Got there." : "¡Perfecto!";
  host.innerHTML = `
    <div class="card build-card ${game.solved ? "solved" : ""}">
      <p class="build-prompt">${esc(item.en)}</p>
      <div class="build-line" aria-label="Your sentence">${
        game.solved
          ? `<span class="build-said" lang="es-ES">${esc(item.es)}</span>`
          : placed.map((t, slot) => tile(t, "line", game.marks?.[slot])).join("") ||
            `<span class="build-empty">Tap the words below</span>`
      }</div>
      <p class="build-hint" aria-live="polite" ${game.hint && !game.solved ? "" : "hidden"}>${game.solved ? "" : game.hint ?? ""}</p>
      ${
        game.solved
          ? `<p class="build-verdict">${verdict}</p>
             ${game.slipped ? `<p class="build-why">${articleReason(item)}</p>` : ""}
             ${item.from ? `<p class="tiny muted build-from">From ${esc(item.from)}</p>` : ""}
             ${sayBlock(game)}
             <div class="btn-row">
               <button class="btn btn-primary" id="build-next" ${game.hearing || state.recorder.isRecording ? "disabled" : ""}>${
                 game.index + 1 < game.items.length ? "Next" : "Finish"
               }</button>
             </div>`
          : `<div class="build-tray">${item.tiles
              .map((t) => (game.placed.includes(t.i) ? `<span class="build-tile build-gap" aria-hidden="true">${esc(t.text)}</span>` : tile(t, "tray")))
              .join("")}</div>
             <div class="btn-row">
               ${game.tries >= 2 ? `<button class="btn btn-ghost" id="build-show">Show me</button>` : ""}
               <button class="btn btn-primary" id="build-check" ${game.placed.length && !game.marks ? "" : "disabled"}>Check</button>
             </div>`
      }
    </div>`;

  const card = host.firstElementChild;
  card.addEventListener("click", (event) => {
    const button = event.target.closest("button.build-tile");
    if (!button || game.solved) return;
    const i = Number(button.dataset.tile);
    const placing = button.dataset.where === "tray";
    if (placing) game.placed.push(i);
    else game.placed = game.placed.filter((x) => x !== i);
    game.marks = null;
    game.hint = null;
    paintBuild();
    if (placing) sayTile(item.tiles[i].text);
  });
  document.getElementById("build-check")?.addEventListener("click", checkBuild);
  document.getElementById("build-show")?.addEventListener("click", showBuild);
  document.getElementById("build-next")?.addEventListener("click", nextBuild);
  const listen = document.getElementById("build-listen");
  /* Not while recording (Codex, on #76): the recorder runs with echo
     cancellation off, so the model played on the speaker would be in her
     take and in its score. Yours and the chips refuse for the same reason. */
  listen?.addEventListener("click", () => {
    if (state.recorder.isRecording || state.recorder.isStarting) return;
    sayAloud(listen, item.es);
  });
  document.getElementById("build-record")?.addEventListener("click", toggleSay);
  card.querySelectorAll("[data-say-chip]").forEach((chip) => chip.addEventListener("click", () => sayChip(chip)));
  document.getElementById("build-yours")?.addEventListener("click", () => {
    if (!game.take?.blob) return;
    stopEverything();
    player.play(game.take.blob).catch(() => toast("Couldn't play that clip."));
  });
  return card;
}

// ------------------------------------------------------------- now say it

/* v83, from Xerra's v167–v176: once the sentence is built, say it. Listen
   (the model, filled green), the mic, and Yours (her last take, filled blue
   and faded until there is one) — each button the colour of the waveform it
   plays in the drill. With the Azure key a take is scored the drill's way
   (`attemptScore`: the words by their sounds, averaged — there is no melody
   here, so nothing comes off) with a chip per word; without it she can
   still hear herself. As many goes as she likes; each replaces the last.

   Nothing is filed. A built sentence is not a card (a frame's never is; a
   card's is drilled in the drill), and only the drill's goes move level two
   and Review — "only spoken attempts count" means attempts in the drill.
   Leaving the sentence (Next, Home) stops a take in progress, and a take
   that finishes after she has moved on is dropped. */
const MIC_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3z"/><path d="M19 11a7 7 0 0 1-14 0" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 18v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;

function sayBlock(game) {
  const recording = state.recorder.isRecording;
  return `
    <div class="say-box">
      <span class="say-label">Now say it</span>
      <div class="say-row">
        <button class="btn btn-primary say-listen" id="build-listen" ${recording ? "disabled" : ""}><span class="say-btn-main">${PLAY_SVG}Listen</span></button>
        <button class="record say-record${recording ? " recording" : ""}" id="build-record"
                aria-label="${recording ? "Stop recording" : "Record yourself saying it"}" aria-pressed="${recording}"
                ${game.hearing ? "disabled" : ""}>
          <span class="record-ring" id="build-record-ring"></span>${MIC_SVG}
        </button>
        <button class="btn btn-you say-yours" id="build-yours" ${game.take?.blob && !recording ? "" : "disabled"}><span class="say-btn-main">${PLAY_SVG}Yours</span></button>
      </div>
      <p class="tiny muted say-note" id="build-say-note">${esc(
        game.sayNote ??
          (settings.hasAzure
            ? "Tap the mic, say it, tap again. As many goes as you like."
            : "Tap the mic, say it, tap again, then play Yours. Scoring needs the Azure key in Settings.")
      )}</p>
      <div id="build-say-result">${takeResult(game)}</div>
    </div>`;
}

function dial(score) {
  const circumference = 2 * Math.PI * 30;
  const dash = (score / 100) * circumference;
  return `
    <div class="dial">
      <svg viewBox="0 0 68 68">
        <circle cx="34" cy="34" r="30" fill="none" stroke="var(--line)" stroke-width="7"/>
        <circle cx="34" cy="34" r="30" fill="none" stroke="${scoreColour(score)}"
                stroke-width="7" stroke-linecap="round" stroke-dasharray="${dash} ${circumference}"/>
      </svg>
      <div class="dial-value">${Math.round(score)}</div>
    </div>`;
}

/* A word as said on its own: no punctuation, shown or spoken. */
const sayable = (word) => String(word ?? "").replace(/^[¿¡"«“(]+|[.,!?;:…»"”)]+$/g, "");

export function takeResult(game) {
  const scored = game.take?.scored;
  if (!scored) return "";
  const score = attemptScore(scored);
  const words = (scored.words ?? [])
    .map((word) => ({ word: sayable(word.word), score: wordScore(word) }))
    .filter((word) => word.word && typeof word.score === "number");
  /* The drill's rule for the weakest word (renderScore): nothing named at
     PASS_GREAT or over, and a tie is not a finding — every word on the
     lowest score is named, or none when more than three are. */
  const lowest = words.length ? Math.min(...words.map((w) => w.score)) : null;
  const tied = lowest === null || lowest >= PASS_GREAT ? [] : words.filter((w) => w.score === lowest);
  const weakest = tied.length > 3 ? [] : tied;
  return `
    <div class="say-result ${score != null ? scoreClass(score) : ""}">
      ${score != null ? dial(score) : ""}
      <div class="say-result-text">
        ${
          score == null
            ? `<b>Heard, not scored.</b>`
            : weakest.length
            ? `<b>Weakest word${weakest.length > 1 ? "s" : ""}: ${weakest.map((w) => `«${esc(w.word)}»`).join(" and ")}</b> at ${Math.round(lowest)}.`
            : tied.length
            ? `<b>Every word about the same</b> — the whole sentence is the one to work on.`
            : `<b>Every word cleared ${PASS_GREAT}.</b>`
        }
        ${scored.transcript ? `<span class="muted">Heard: ${esc(scored.transcript)}</span>` : ""}
      </div>
    </div>
    ${
      words.length
        ? `<div class="chips say-chips">${words
            .map(
              (w) =>
                `<button class="chip say-chip ${scoreClass(w.score)}" data-say-chip="${esc(w.word)}" lang="es-ES"
                         aria-label="Hear ${esc(w.word)}">${PLAY_SVG}${esc(w.word)} <b>${Math.round(w.score)}</b></button>`
            )
            .join("")}</div>
           <p class="tiny muted say-chip-note">Tap a word to hear it; tap it again to hear it slowly.</p>`
        : ""
    }`;
}

/* A word chip says its word (Xerra's v168): synthesised on its own, cached
   like any line. A second tap on the same chip says it at Slow's rate, a
   third at full speed again — one control rather than a row of Slow buttons
   under every chip. */
function sayChip(chip) {
  const game = state.build;
  if (!game || state.recorder.isRecording) return;
  const word = chip.dataset.sayChip;
  const slow = game.lastChip === word && !game.lastChipSlow;
  game.lastChip = word;
  game.lastChipSlow = slow;
  sayAloud(chip, word, "Couldn't play that word.", { rate: slow ? settings.slowRate : 1 });
}

async function toggleSay() {
  const game = state.build;
  if (!game?.solved || game.hearing) return;
  const item = game.items[game.index];
  const here = () => state.build === game && game.items[game.index] === item && game.solved;
  if (state.recorder.isRecording) {
    clearInterval(state.levelTimer);
    state.levelTimer = null;
    game.hearing = true;
    const result = await state.recorder.stop();
    if (!here()) return;
    if (!result) {
      game.hearing = false;
      game.sayNote = "Too short — try again.";
      paintBuild();
      return;
    }
    game.take = { blob: result.blob, scored: null };
    if (!settings.hasAzure) {
      game.hearing = false;
      game.sayNote = "Play Yours to hear it beside Listen.";
      paintBuild();
      return;
    }
    game.sayNote = "Scoring…";
    paintBuild();
    const scored = await scoring.score(result.blob, { text: item.es, language: "es-ES" }, settings);
    if (!here()) return;
    game.hearing = false;
    game.take.scored = scored;
    game.sayNote = scored ? "Again? Tap the mic." : scoring.lastError || "Couldn't score that. Try again.";
    paintBuild();
    return;
  }
  stopEverything();
  state.recorder = new Recorder();
  try {
    await state.recorder.start();
  } catch (error) {
    // Cancelled while waiting for the mic (a second tap, or leaving): not an error.
    if (error?.name === "AbortError") return;
    toast(
      String(error?.name) === "NotAllowedError"
        ? "Microphone blocked. Allow it in Safari's site settings."
        : "Couldn't start recording."
    );
    return;
  }
  if (!here()) {
    state.recorder.cancel();
    return;
  }
  game.sayNote = null;
  game.lastChip = null;
  paintBuild();
  const ring = document.getElementById("build-record-ring");
  const listening = () => {
    const note = document.getElementById("build-say-note");
    if (note) note.textContent = `Listening… ${state.recorder.elapsed().toFixed(1)}s. Tap again when you've said it.`;
    if (ring) ring.style.transform = `scale(${1 + state.recorder.level() * 0.35})`;
  };
  listening();
  state.levelTimer = setInterval(listening, 60);
}

/* A tile says itself as it goes onto the line — asked for so that she hears
   the words as she builds. Placing only: taking one back is undoing, and
   silence keeps the two gestures apart. Every tile speaks alike, decoys too,
   so the sound carries no verdict. Azure only, as in Match: the iOS browser
   voice can fail silently, and its toast would fire on every tap. The busy
   flag goes on the tile just painted onto the line, which the next repaint
   replaces — so a quick second tap is never refused as busy; it stops the
   first and is said instead. */
function sayTile(text) {
  if (!settings.hasAzure) return;
  const line = document.querySelectorAll(".build-line .build-tile");
  const el = line[line.length - 1];
  if (el) sayAloud(el, text, "");
}

function checkBuild() {
  const game = state.build;
  const item = game.items[game.index];
  const placed = game.placed.map((i) => item.tiles[i].text);
  if (placed.includes(item.wrong)) game.slipped = true;
  if (normaliseSentence(placed.join(" ")) === normaliseSentence(item.answer.join(" "))) {
    solve();
    return;
  }
  game.misses += 1;
  game.tries += 1;
  game.marks = marksFor(item, placed);
  game.hint = hintFor(item, placed, game.tries);
  paintBuild();
  // The shake is the moment it lands; the marks are what stays.
  document.querySelectorAll(".build-line .build-tile:not(.mark-ok)").forEach((el) => {
    el.classList.add("miss");
    setTimeout(() => el.classList.remove("miss"), 500);
  });
}

function showBuild() {
  const game = state.build;
  const item = game.items[game.index];
  game.misses += 1;
  game.shown = true;
  game.marks = null;
  game.hint = null;
  const free = [...item.tiles];
  game.placed = item.answer.map((text) => {
    const at = free.findIndex((t) => t && t.text === text);
    const t = free[at];
    free[at] = null;
    return t.i;
  });
  solve();
}

function solve() {
  const game = state.build;
  game.solved = true;
  if (!game.shown) awards.recordBuilt();
  const card = paintBuild();
  /* Said as it lands, like a matched pair — Azure only, because the browser
     voice on iOS fails silently and its toast would fire on every sentence.
     Listen beside it goes through sayAloud whatever the voice. */
  const listen = document.getElementById("build-listen");
  if (settings.hasAzure && listen) sayAloud(listen, game.items[game.index].es, "");
  card?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  checkAwards();
}

function nextBuild() {
  const game = state.build;
  if (game.index + 1 >= game.items.length) {
    stopEverything();
    game.finishedAt = Date.now();
    awards.recordBuildRound({ misses: game.misses });
    paintBuild();
    checkAwards();
    return;
  }
  stopEverything();
  Object.assign(game, {
    index: game.index + 1, placed: [], tries: 0, solved: false, shown: false, marks: null, hint: null, slipped: false,
    take: null, hearing: false, sayNote: null, lastChip: null, lastChipSlow: false,
  });
  paintBuild();
}

function paintBuildDone(host) {
  const game = state.build;
  const seconds = Math.round((game.finishedAt - game.startedAt) / 1000);
  const n = game.items.length;
  const total = awards.build.total;
  host.innerHTML = `
    <div class="card match-result">
      <h2>${game.misses ? `Done — ${game.misses} miss${game.misses === 1 ? "" : "es"}.` : `Perfect! ${n} of ${n}, no misses.`}</h2>
      <p class="muted" style="margin:6px 0 12px">${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}. ${total} sentence${total === 1 ? "" : "s"} built all told.</p>
      <div class="btn-row">
        <button class="btn btn-primary" id="build-again">Another round</button>
      </div>
    </div>`;
  document.getElementById("build-again").onclick = startBuild;
}

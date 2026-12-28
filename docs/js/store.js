// Persistence. Ported from Xerra and simplified for a one-language course.
//
// Metadata (custom phrases, attempts, progress, settings) lives in
// localStorage as JSON. Audio blobs live in IndexedDB, the only place iOS
// Safari will hold binary data of any size.
//
// Course phrases are NOT stored here — they live in content.js as code, with
// stable ids that attempts reference. Only Deb's own added phrases, her edits
// to course phrases (as overrides), her stars and her results are data. That
// removes Xerra's whole seeding/versioning machinery.
//
// iOS can evict a web app's storage after long disuse. Anything you'd be sad
// to lose should be exported from Settings.

import { COURSE_LANGUAGE, COURSE_PHRASES } from "./content.js";

const KEYS = {
  phrases: "debolingo.phrases",
  attempts: "debolingo.attempts",
  progress: "debolingo.progress",
  settings: "debolingo.settings",
  favourites: "debolingo.favourites",
  overrides: "debolingo.overrides",
  notes: "debolingo.notes",
  replies: "debolingo.replies",
  past: "debolingo.past",
  purgedAudio: "debolingo.purgedAudio",
  leftoverAudio: "debolingo.leftoverAudio",
  aboutMe: "debolingo.aboutMe",
  awards: "debolingo.awards",
  stories: "debolingo.stories",
  reviewAside: "debolingo.reviewAside",
};

// The fields an edit can touch. Course phrases are code, so editing one is
// stored as an override keyed by phrase id rather than as a copy — content.js
// stays the source of truth, and a later course revision still reaches every
// phrase Deb hasn't personally changed.
const EDITABLE = [
  "text",
  "translation",
  "focusNote",
  "situation",
  "usageNote",
  /* The keyword-picture pair — see the Palabras unit in content.js. They are
     editable like anything else on a card, and deliberately so: a picture you
     invented yourself outlasts one you were handed, so the course's version is
     a starting point and "Reset to the original" is the way back from a worse
     one. Any card can carry them, not just a Palabras word — Deb can hang a
     picture on a word inside a phrase she keeps losing. */
  "sounds",
  "picture",
  /* And which colour that picture paints the object — see `genderOf` below.
     A course card gets its gender from its own article and needs no override,
     but a card whose article lies (`el agua` is feminine) does, and an override
     that isn't in this list is dropped on save without a word. */
  "gender",
];

/* Cards the assistant writes about Deb's own life, from an English interview.
   They are ordinary cards of hers in every way — they drill, star, score,
   level up, export, edit and delete like anything she typed into Add — so
   this is a name they carry in `deck`, not a flag anything has to test for.
   The one thing it buys is a unit of their own on the path; a card with no
   `deck` at all is a Lo tuyo card, which is every card that predates this. */
export const ABOUT_DECK = "Sobre mí";

/* Where a phrase asked for in the moment is filed. An ordinary deck name like
   ABOUT_DECK, and it buys exactly the same one thing: a section of its own to
   be listed in. `ownUnit` skips both, or a Quick card would appear twice — once
   behind its tile and once on the path under "Lo tuyo". */
export const QUICK_DECK = "Quick";

/* And where a word you add yourself is filed. The Palabras unit is course
   content in content.js and cannot be added to, so your own words need a pile
   of their own — which the Words section then shows underneath the course
   unit. An ordinary deck name, like the two above. */
export const WORDS_DECK = "Words";

/* Level two. A card is read aloud until it has been said well four times;
   after that the drill shows only the English and Deb has to produce the
   Spanish from memory. Trying to remember is the part that makes it stick —
   reading it off the screen a hundredth time doesn't.

   Was two, which turned out to be quick: two good goes on the same morning
   promoted a card that hadn't been away from the screen long enough to have
   been remembered rather than just repeated. Nothing stores the level — it is
   computed live from the attempts — so raising this demotes the cards that
   only just cleared the old line, which is the intended effect and not a
   migration to write. Xerra uses the same number; keep them in step. */
export const RECALL_AFTER = 4;
const RECALL_PASS = 75; // the same "understandable" line the lesson banner uses
/* Goes kept in full for each phrase; older ones are folded into
   `library.past` (see `library.prune`). */
export const ATTEMPTS_KEEP = 5;
// How long a recording no go points at is kept, in case its go comes back.
export const LEFTOVER_DAYS = 30;
/* The review ladder, in days — see `library.reviewOf`. Ported from Xerra. */
const REVIEW_DAYS = [1, 2, 4, 8, 16, 32, 64];
/* A day with a miss in it takes the card this many rungs down the ladder. */
const REVIEW_STEP_BACK = 2;
/* Missed on this many days running, a card is rested this many days. */
const REVIEW_REST_AFTER = 3;
const REVIEW_REST_DAYS = 7;
/* A card shown in Review and not said is put aside this many days. */
export const REVIEW_ASIDE_DAYS = 3;

/* The shape a past sentence has — Xerra's dot-and-line table, cut down to the
   three shapes Deb's course teaches: a dot in a box, a line, and a line
   reaching now. (`both` and the pluperfect stay over in Xerra until she wants
   them; a new shape is an entry here and cards that name it.) On the El pasado
   lessons the drill asks which shape the sentence is *before* it will show the
   Spanish — deciding from the meaning alone is the thing that transfers to
   speaking, where the decision comes before the words.

   The one association these lessons exist to build is ending ↔ shape — the
   line IS -aba/-ía — so `endings` is not a footnote here the way `term` is:
   the gate prints it in bold on every choice button and the verdict says it
   in big print (`.aspect-endings` in app.css). That emphasis is Deb-o's own;
   Xerra keeps term and endings on one quiet line. One fixed language, so
   `endings` are plain strings where Xerra keys them by locale.

   The two `base` shapes are always offered — dot-or-line is the question every
   past sentence poses — and the present perfect joins only in a lesson that
   actually contains one, so a lesson's contents are load-bearing. */
export const ASPECTS = {
  dot: {
    /* Square brackets because the box is shut — against the present perfect's
       round ones, which are a stretch of time still open into now. */
    mark: "[●]",
    label: "A dot in a box",
    gloss: "an event in a time-boxed past",
    term: "preterite (simple past)",
    endings: "-é · -ó · -í — stress at the very end",
    base: true,
  },
  line: {
    mark: "▬▬",
    label: "A line",
    gloss: "a habit, a state, a background",
    term: "imperfect",
    endings: "-aba · -ía — always the line",
    base: true,
  },
  /* A line back in the past, dashed forward into the dot of now; the brackets
     are the stretch of time — today, this week — that still has now inside it.
     That bracket is what chooses it over the preterite in Spain. */
  presentPerfect: {
    mark: "(▬···●)",
    label: "A line reaching now",
    gloss: "in a stretch of time that includes today",
    term: "present perfect",
    endings: "he · has · ha + -ado / -ido — the 'I have gone / eaten' one",
  },
};

/* Which shapes the gate offers: the base pair always, anything else only when
   the queue in front of Deb actually contains it. A choice that is never the
   answer anywhere in the lesson is noise read past every time. */
export function aspectChoices(queue) {
  const inPlay = new Set((queue ?? []).map((p) => p?.aspect).filter((key) => ASPECTS[key]));
  return Object.keys(ASPECTS).filter((key) => ASPECTS[key].base || inPlay.has(key));
}

/* The shape this card asks about — the table entry plus the card's own note
   saying why *this* sentence is that shape. Null for every card without an
   aspect, which is every card outside the El pasado lessons. */
export function aspectOf(phrase) {
  const key = phrase?.aspect;
  if (!key || !ASPECTS[key]) return null;
  return { key, ...ASPECTS[key], note: phrase.aspectNote || null };
}

const DB_NAME = "debolingo";
/* Bumped to 2 for the pictures store. The upgrade handler creates whatever is
   missing rather than assuming a fresh database, so an existing install keeps
   its recordings and its cached model audio and simply gains the third box. */
const DB_VERSION = 2;
const STORE_MODEL = "modelAudio";
const STORE_RECORDINGS = "recordings";
const STORE_PICTURES = "pictures";

// ---------------------------------------------------------------- IndexedDB

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_MODEL)) db.createObjectStore(STORE_MODEL);
      if (!db.objectStoreNames.contains(STORE_RECORDINGS)) db.createObjectStore(STORE_RECORDINGS);
      if (!db.objectStoreNames.contains(STORE_PICTURES)) db.createObjectStore(STORE_PICTURES);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function idbPut(store, key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value, key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException("The write was stopped.", "AbortError"));
  });
}

async function idbGet(store, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const request = tx.objectStore(store).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function idbDelete(store, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException("The write was stopped.", "AbortError"));
  });
}

/* Many keys in one transaction: all go or none do. */
async function idbDeleteMany(store, keys) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    for (const key of keys) tx.objectStore(store).delete(key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException("The write was stopped.", "AbortError"));
  });
}
async function idbKeys(store) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const request = tx.objectStore(store).getAllKeys();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

async function idbClear(store) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException("The write was stopped.", "AbortError"));
  });
}

/* Blue for masculine, pink for feminine — the gender cue inside a keyword
   picture.

   Every mnemonic system that teaches gendered nouns bakes a fixed cue into the
   scene: Linkword puts a boxer in every masculine one and perfume in every
   feminine one, Fluent Forever puts the two genders in two different rooms.
   Colour is the popular one and it is the weakest of the three as prose — a
   colour is not an event. What rescues it here is that these scenes get
   *drawn*: `picture` is a sentence and the drawing is made from that sentence,
   so "the fork is pink" is a thing the image model can put on the screen and a
   thing you can see in a thumbnail without reading a word.

   What is coloured is the object the word names, never the whole scene. One
   pink fork is a hook; a pink wash over everything competes with the picture it
   is supposed to be marking.

   The gender is read off the card's own article, so no course content had to
   learn about it and a noun typed into the editor gets the cue for free.
   `phrase.gender` overrides that where the article lies. Ported from Xerra,
   whose table covers three languages; this one is Spanish. */
/* `article` is what the learner actually reaches for. "Masculine" is the
   grammar word for it, and useful in the picture cue, but when you are filing a
   word the question in your head is "el or la?" — so that is what the field
   asks, with the colour it paints beside it. */
export const GENDERS = {
  m: { label: "masculine", colour: "blue", article: "el" },
  f: { label: "feminine", colour: "pink", article: "la" },
};

const ARTICLE_GENDER = new Map([
  ["el", "m"], ["los", "m"], ["un", "m"], ["unos", "m"],
  ["la", "f"], ["las", "f"], ["una", "f"], ["unas", "f"],
]);

/* Feminine nouns that take `el` in the singular because they open on a stressed
   a-: it is *el agua fría*, and a cue that painted the water blue would teach
   the wrong agreement. This is the trap Spanish has where Catalan has `l'` —
   the word whose gender you cannot read off the article in front of it.
   Deliberately the common ones rather than a lexicon: the editor's own field is
   the answer for anything past them. */
const EL_BUT_FEMININE = new Set([
  "agua", "alma", "ala", "arma", "aula", "área", "águila", "hacha", "hambre",
]);

/** "m", "f", or null for a card that isn't a gendered noun. */
export function genderOf(phrase) {
  if (phrase?.gender && GENDERS[phrase.gender]) return phrase.gender;
  const text = (phrase?.text ?? "").trim();
  /* Only a noun phrase is read for its article. "La cuenta, por favor" also
     starts with "la", and a sentence is not a thing with a gender to paint — so
     anything punctuated like a sentence, or longer than an article and a word
     or two, is left alone rather than guessed at. An explicit `gender` above
     overrides this, which is how a card can opt in regardless. */
  const words = text.split(/\s+/);
  if (words.length > 3 || /[.,;:!?¿¡]/.test(text)) return null;
  const gender = ARTICLE_GENDER.get(words[0]?.toLowerCase());
  if (gender === "m" && EL_BUT_FEMININE.has(words[1]?.toLowerCase())) return "f";
  return gender || null;
}

export const audioStore = {
  putModel: (key, blob) => idbPut(STORE_MODEL, key, blob),
  getModel: (key) => idbGet(STORE_MODEL, key),
  putRecording: (key, blob) => idbPut(STORE_RECORDINGS, key, blob),
  getRecording: (key) => idbGet(STORE_RECORDINGS, key),
  deleteRecording: (key) => idbDelete(STORE_RECORDINGS, key),
  deleteRecordings: (keys) => idbDeleteMany(STORE_RECORDINGS, keys),
  recordingKeys: () => idbKeys(STORE_RECORDINGS),
  clearModelCache: () => idbClear(STORE_MODEL),

  putPicture: (key, blob) => idbPut(STORE_PICTURES, key, blob),
  getPicture: (key) => idbGet(STORE_PICTURES, key),
  deletePicture: (key) => idbDelete(STORE_PICTURES, key),
  clearPictures: () => idbClear(STORE_PICTURES),

  async usage() {
    if (!navigator.storage?.estimate) return null;
    const { usage, quota } = await navigator.storage.estimate();
    return { usage, quota };
  },
};

// ------------------------------------------------------------------ helpers

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/* A write the phone refuses (storage full, mostly) used to be a console
   warning and nothing else: the screen showed the change, the phone never
   kept it, and an import said "Imported." over a half-written library. Now
   every failure is counted and handed to `storageHealth.onFailure`, which
   the app points at a toast, and `importJSON` reads the count to know
   whether to roll back. From Xerra's v181–v182. */
export const storageHealth = {
  failures: 0,
  lastError: null,
  onFailure: null,
  /* Set once a restore has been rolled back. Memory then holds the backup
     that did not fit while the disk holds the library as it was, and any save
     before the reload would put the one over the other. */
  frozen: false,
};

function writeJSON(key, value) {
  if (storageHealth.frozen) return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn("Storage write failed", error);
    storageHealth.failures += 1;
    storageHealth.lastError = error;
    try {
      storageHealth.onFailure?.(key, error);
    } catch {
      // The reporter must never be the thing that breaks the save path.
    }
    return false;
  }
}

/** A restore that was rolled back: what is on disk is the library as it was. */
export class RestoreFailed extends Error {}

/* A backup is checked whole before any of it replaces anything — a null in
   a list used to be stored and then stop the app at its next start. Returns
   the problem, or null. */
/* Every backup says which app wrote it (`app`, the storage prefix) and in
   what shape (`format`). The four family apps keep much the same fields, so
   before this a Mum-o-lingo backup restored into Dad-o-lingo replaced his
   library with hers (Codex's review). A file that names another app is
   refused; one that names none was written before the tag, and Settings says
   it cannot tell where it came from. */
export const BACKUP_APP = "debolingo";
/* 2 (v89): older goes arrive folded in `past`. An app that didn't know the
   field would drop them, and the levels with them, so it must refuse the file.
   Format 1 is still read. */
export const BACKUP_FORMAT = 2;
const BACKUP_NAMES = {
  xerra: "fin·o·lingo",
  debolingo: "Deb-o-lingo",
  mumolingo: "Mum-o-lingo",
  dadolingo: "Dad-o-lingo",
};

const isRecord = (item) => Boolean(item) && typeof item === "object" && !Array.isArray(item);
const isListOfRecords = (list) => Array.isArray(list) && list.every(isRecord);
/* An edit to a course card: the fields it changes, each a string or null. */
const isEdit = (edit) => isRecord(edit) && Object.values(edit).every((value) => value == null || typeof value === "string");
/* The shape of what is kept beside a phrase, by phrase id. */
const BESIDE = { overrides: isEdit, notes: isListOfRecords, replies: isListOfRecords };

/** A stored map by phrase id, with any entry of the wrong shape dropped. */
const cleanMap = (data, fits) => Object.fromEntries(Object.entries(isRecord(data) ? data : {}).filter(([, value]) => fits(value)));

/* The older goes, folded (`library.past`), as this app writes them. Anything
   else is refused: read past, it would quietly cost the levels they hold up. */
const isPast = (p) =>
  isRecord(p) &&
  [p.n, p.good, p.streak, p.missRun].every(Number.isFinite) &&
  [p.best, p.first, p.last].every((value) => value == null || Number.isFinite(value)) &&
  (p.day == null || typeof p.day === "string") &&
  (p.pro == null || (Number.isFinite(p.pro.best) && isRecord(p.pro.tiers) && Object.values(p.pro.tiers).every((t) => Array.isArray(t) && t.length === 2 && t.every(Number.isFinite))));

export function backupProblem(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "That isn't a backup file.";
  /* A file with neither tag was written before them (legacy). One with
     either must have both, well formed (Codex, #177): a tagged file with no
     format, or a string for one, is not a backup this code wrote. */
  const tagged = parsed.app != null || parsed.format != null;
  if (tagged && parsed.app !== BACKUP_APP) {
    if (typeof parsed.app !== "string" || !parsed.app) return "That backup doesn't say which app it is from.";
    return `That is a backup from ${BACKUP_NAMES[parsed.app] ?? String(parsed.app)}, not Deb-o-lingo.`;
  }
  if (tagged && !(Number.isInteger(parsed.format) && parsed.format >= 1)) return "That backup's version is damaged.";
  if (tagged && parsed.format > BACKUP_FORMAT) {
    return "That backup was made by a newer version of the app. Update first (Settings → Version).";
  }
  if (!tagged && Array.isArray(parsed.phrases)) return "That looks like a backup from fin·o·lingo, not Deb-o-lingo.";
  if (!Array.isArray(parsed.customPhrases) && !Array.isArray(parsed.attempts)) {
    return "That doesn't look like a Deb-o-lingo backup.";
  }
  for (const field of ["customPhrases", "attempts", "favourites"]) {
    if (parsed[field] !== undefined && !Array.isArray(parsed[field])) return `The ${field} in that file are damaged.`;
  }
  const ids = new Set();
  for (const [i, phrase] of (parsed.customPhrases ?? []).entries()) {
    const strings = ["deck", "translation", "focusNote", "picture", "sounds", "situation", "usageNote", "gender"];
    const ok =
      phrase && typeof phrase === "object" && typeof phrase.id === "string" && phrase.id && typeof phrase.text === "string" &&
      !strings.some((key) => phrase[key] != null && typeof phrase[key] !== "string");
    if (!ok) return `Phrase ${i + 1} in that file is damaged.`;
    if (ids.has(phrase.id)) return `Two phrases in that file share an id (${phrase.id}).`;
    ids.add(phrase.id);
  }
  for (const [i, attempt] of (parsed.attempts ?? []).entries()) {
    if (!attempt || typeof attempt !== "object" || typeof attempt.id !== "string" || typeof attempt.phraseID !== "string") {
      return `Attempt ${i + 1} in that file is damaged.`;
    }
    if (attempt.words != null && !isListOfRecords(attempt.words)) return `Attempt ${i + 1} in that file is damaged (its words).`;
  }
  for (const key of ["overrides", "notes", "replies", "progress"]) {
    const v = parsed[key];
    if (v != null && (typeof v !== "object" || Array.isArray(v))) return `The ${key} in that file are damaged.`;
  }
  for (const [key, fits] of Object.entries(BESIDE)) {
    if (!Object.values(parsed[key] ?? {}).every(fits)) return `The ${key} in that file are damaged.`;
  }
  // Every backup in format 2 carries them; an earlier one never does.
  if (parsed.past !== undefined || parsed.format >= 2) {
    if (!isRecord(parsed.past) || !Object.values(parsed.past).every(isPast)) return "The older goes in that file are damaged.";
  }
  return null;
}

/* The one number the app shows and judges by: how the whole phrase went.

   v76 made it the whole phrase instead of the weakest word — one stubborn
   sound failed the whole card, every time, and Deb was disheartened. v77
   made it honest again: averaging Azure's *word* scores let a broad English
   accent through at 90 and more, because Azure's word score is far kinder
   than the sounds inside it. Measured on one phone's takes of eight café
   phrases, each said three ways (best effort, a UK guiri accent, an
   Englishman's American doing bad Spanish): "vaso" in the guiri take was a
   word score of 94 over sounds of 74, 75, 41 and 11. So:

   - **each word is the mean of its sounds** (`wordScore`) — Azure's per-
     phoneme accuracy — falling back to its word score when Azure gave no
     sounds. A word marked omitted counts zero; a word marked inserted (said
     but not in the card) is not part of the card and is left out;
   - **the phrase is the mean of its words** (`wordsScore`);
   - **the melody can only take off**, never add: below MELODY_FREE (60) on
     `attempt.intonation` the score loses a fifth of the shortfall — a tune
     at 0 costs 12. It was +20% of the score in v76, which gave silence a
     melody of 100 and twenty free points; and on those takes the melody of
     a best effort ranged 49–100, too noisy to hand out credit on. It counts
     only when Azure heard at least one word.

   On those takes: best effort 72–100 (mean 92), the guiri 12–73 (57), the
   impression 0–79 (41); v76 had them at 94, 73 and 44. `notes/drill.md`.

   Every attempt is read this way, the old ones included: sounds have been
   stored on every scored attempt since the first version. Azure's aggregates
   are the fallback for an attempt that somehow has no words.

   Xerra keeps the weakest word. This one is deliberately Deb-o-lingo's own. */
export const MELODY_FREE = 60;
export const MELODY_WEIGHT = 0.2;

/** One word's score, 0–100, or null if it has none (or is not in the card). */
export function wordScore(word) {
  if (!word || word.errorType === "Insertion") return null;
  if (word.errorType === "Omission") return 0;
  const sounds = (word.phonemes ?? []).map((p) => p.score).filter((v) => typeof v === "number");
  if (sounds.length) return sounds.reduce((a, b) => a + b, 0) / sounds.length;
  // An older go: the sounds have been let go and their mean kept (`slimWord`).
  if (typeof word.soundScore === "number") return word.soundScore;
  return typeof word.score === "number" ? word.score : null;
}

/* A word without its sound-by-sound detail, which is most of what a go weighs
   and is only ever shown on the go just made. The score is read off the sounds,
   so their mean stays: without it the word would fall back to Azure's own
   score, which is far kinder, and old goes would quietly go up. */
function slimWord({ phonemes, ...word }) {
  const score = wordScore({ ...word, phonemes });
  return (phonemes ?? []).some((p) => typeof p.score === "number") && score != null ? { ...word, soundScore: score } : word;
}

export function wordsScore(attempt) {
  const scores = (attempt?.words ?? []).map(wordScore).filter((score) => typeof score === "number");
  if (scores.length) return scores.reduce((a, b) => a + b, 0) / scores.length;
  return attempt?.accuracy ?? attempt?.overall ?? null;
}

export function attemptScore(attempt) {
  const words = wordsScore(attempt);
  if (words == null) return null;
  const melody = attempt?.intonation;
  const heard = (attempt?.words ?? []).some((w) => w.errorType !== "Omission" && w.errorType !== "Insertion");
  if (typeof melody !== "number" || !heard) return words;
  return Math.max(0, words - MELODY_WEIGHT * Math.max(0, MELODY_FREE - melody));
}

/** True when Azure ran and heard no speech. A go that could not be scored for
    any other reason (no key, no signal) is not marked and still counts as said. */
export function attemptScoringFailed(attempt) {
  return Boolean(attempt?.scoringFailed);
}

export function uid() {
  return (crypto.randomUUID?.() ?? String(Date.now() + Math.random())).toString();
}

/** Local calendar day as YYYY-MM-DD — streaks care about Deb's days, not UTC's. */
export function localDay(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// ------------------------------------------------------------------ library
//
// Custom phrases + attempts. Course phrases come in via content.js but share
// the same attempt history, keyed by phrase id.

/* A go Azure heard nothing in (`scoringFailed`) is neither a good one nor a
   miss. Any other counts: a scored one if it passed, an unscored one on its own. */
const wasHeard = (attempt) => !attempt?.scoringFailed;
const isMiss = (attempt) => attemptScore(attempt) != null && attemptScore(attempt) < RECALL_PASS;

/** One finished day on the review ladder. */
const climb = ({ streak, missRun }, missed) =>
  missed
    ? { streak: Math.max(0, streak - REVIEW_STEP_BACK), missRun: missRun + 1 }
    : { streak: Math.min(streak + 1, REVIEW_DAYS.length), missRun: 0 };

/* The day the prizes count from (`awards.since`). Read off the disk at start,
   when the library loads before the prizes do. */
function prizesSince() {
  const since = awards.since ?? readJSON(KEYS.awards, {})?.since;
  return /^\d{4}-\d{2}-\d{2}$/.test(since ?? "") ? since : localDay();
}

/* What the pronunciation prizes need from a go that is let go: the best blend,
   and for each tier how many goes cleared it and when the first did. */
function foldPro(pro, attempt) {
  const score = attempt.overall;
  const next = { best: Math.max(pro?.best ?? 0, score), tiers: { ...pro?.tiers } };
  for (const tier of PRO_TIERS) {
    if (score < tier) break;
    const [count, first] = next.tiers[tier] ?? [0, new Date(attempt.recordedAt).getTime()];
    next.tiers[tier] = [count + 1, first];
  }
  return next;
}

/** Add one go to a phrase's summary of old ones. Oldest first. */
function foldAttempt(past, attempt) {
  const next = { ...(past ?? { n: 0, good: 0, best: null, first: null, last: null, streak: 0, missRun: 0, day: null, missed: false }) };
  next.n += 1;
  if (wasHeard(attempt) && !isMiss(attempt)) next.good += 1;
  const score = attemptScore(attempt);
  if (typeof score === "number") {
    next.best = Math.max(next.best ?? 0, score);
    next.first ??= score;
  }
  const at = new Date(attempt.recordedAt);
  if (!wasHeard(attempt) || Number.isNaN(at.getTime())) return next;
  if (typeof attempt.overall === "number" && localDay(at) >= prizesSince()) next.pro = foldPro(next.pro, attempt);
  const day = localDay(at);
  if (next.day !== day) {
    if (next.day) Object.assign(next, climb(next, next.missed));
    next.day = day;
    next.missed = false;
  }
  next.missed ||= isMiss(attempt);
  next.last = at.getTime();
  return next;
}

/** A stored or imported `past`, with anything not shaped like one dropped. */
function cleanPast(data) {
  const past = {};
  const number = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  for (const [id, p] of Object.entries(isRecord(data) ? data : {})) {
    if (!isRecord(p)) continue;
    past[id] = {
      n: number(p.n) ?? 0,
      good: number(p.good) ?? 0,
      best: number(p.best),
      first: number(p.first),
      last: number(p.last),
      streak: number(p.streak) ?? 0,
      missRun: number(p.missRun) ?? 0,
      day: typeof p.day === "string" ? p.day : null,
      missed: p.missed === true,
    };
    if (number(p.pro?.best) != null) {
      const tiers = Object.entries(isRecord(p.pro.tiers) ? p.pro.tiers : {});
      past[id].pro = {
        best: p.pro.best,
        tiers: Object.fromEntries(tiers.filter(([, t]) => Array.isArray(t) && number(t[0]) != null && number(t[1]) != null)),
      };
    }
  }
  return past;
}

/* What is on disk under some keys, and putting it back. Every key is cleared
   before any is written: the strings fitted together before, and one at a time
   the first could be refused while a longer second was still there. Returns
   the keys that did not go back. */
const storedStrings = (keys) => Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)]));

function putBack(stored) {
  for (const key of Object.keys(stored)) localStorage.removeItem(key);
  const lost = [];
  for (const [key, value] of Object.entries(stored)) {
    if (value === null) continue;
    try {
      localStorage.setItem(key, value);
    } catch {
      // Checked below.
    }
    if (localStorage.getItem(key) !== value) lost.push(key);
  }
  if (lost.length) console.warn("Couldn't put back", lost);
  return lost;
}

export const library = {
  customPhrases: [],
  attempts: [],
  favourites: [], // phrase ids — course and custom alike
  overrides: {}, // course phrase id -> the fields Deb has changed
  /* Two more stores keyed by phrase id, for the same reason favourites is one:
     a course phrase is code, so anything Deb accumulates against it has to
     live beside it rather than on it. Neither is an *edit*, so neither belongs
     in `overrides` — an override is a diff against content.js that "Reset to
     the original" throws away, and losing the answer you kept about a phrase
     because you reset its wording would be wrong. */
  notes: {}, // phrase id -> answers kept from a chat
  replies: {}, // phrase id -> what you might hear back

  load() {
    // Anything not shaped like a record is dropped at the door (from Xerra).
    const own = readJSON(KEYS.phrases, []);
    const attempts = readJSON(KEYS.attempts, []);
    this.customPhrases = (Array.isArray(own) ? own : []).filter(
      (p) => p && typeof p === "object" && typeof p.id === "string" && typeof p.text === "string"
    );
    this.attempts = (Array.isArray(attempts) ? attempts : []).filter(
      (a) => a && typeof a === "object" && typeof a.phraseID === "string"
    );
    for (const a of this.attempts) if (a.words != null && !isListOfRecords(a.words)) a.words = [];
    this.past = cleanPast(readJSON(KEYS.past, {}));
    // First, so a full phone has room again before anything below saves.
    this.prune();
    this.clearPurgedAudio();
    const favourites = readJSON(KEYS.favourites, []);
    this.favourites = Array.isArray(favourites) ? favourites : [];
    for (const [key, fits] of Object.entries(BESIDE)) this[key] = cleanMap(readJSON(KEYS[key], {}), fits);
    this.loadAside(readJSON(KEYS.reviewAside, {}));
  },

  saveCustom() {
    return writeJSON(KEYS.phrases, this.customPhrases);
  },
  saveAttempts() {
    return writeJSON(KEYS.attempts, this.attempts);
  },
  saveFavourites() {
    return writeJSON(KEYS.favourites, this.favourites);
  },
  saveOverrides() {
    return writeJSON(KEYS.overrides, this.overrides);
  },
  saveNotes() {
    return writeJSON(KEYS.notes, this.notes);
  },
  saveReplies() {
    return writeJSON(KEYS.replies, this.replies);
  },

  /** A stored phrase as the app should see it: edits applied, star, notes and
      replies attached. Everything that reads a phrase goes through here. */
  decorate(phrase) {
    return {
      ...phrase,
      ...(this.overrides[phrase.id] ?? {}),
      favourite: this.favourites.includes(phrase.id),
      notes: this.notes[phrase.id] ?? [],
      replies: this.replies[phrase.id] ?? [],
    };
  },

  coursePhrases() {
    return COURSE_PHRASES.map((p) => this.decorate(p));
  },

  ownPhrases() {
    return this.customPhrases.map((p) => this.decorate(p));
  },

  /** Every phrase — course first, then Deb's own. */
  allPhrases() {
    return [...this.coursePhrases(), ...this.ownPhrases()];
  },

  /** Only the ones there's actually something to say — see captures below. */
  drillable() {
    return this.allPhrases().filter((p) => p.text.trim());
  },

  /* A card can be jotted down in English with the Spanish left blank, to be
     filled in later. It's a real phrase in every other way, but there's
     nothing to speak yet, so it stays out of every drill queue. */
  captures() {
    return this.ownPhrases().filter((p) => !p.text.trim());
  },

  favouritePhrases() {
    return this.allPhrases().filter((p) => p.favourite);
  },

  phraseById(id) {
    return this.allPhrases().find((p) => p.id === id) ?? null;
  },

  isCourse(phraseID) {
    return COURSE_PHRASES.some((p) => p.id === phraseID);
  },

  isEdited(phraseID) {
    return Boolean(this.overrides[phraseID]);
  },

  toggleFavourite(phraseID) {
    const at = this.favourites.indexOf(phraseID);
    if (at === -1) this.favourites.push(phraseID);
    else this.favourites.splice(at, 1);
    this.saveFavourites();
    return at === -1;
  },

  /* Answers kept from a chat, and what you might hear back. Both are stored by
     phrase id and both return the new list rather than mutating anything,
     because a Deb phrase is a *decorated copy* — Xerra can mutate the object
     its queue is holding, and here that object is a copy `decorate()` made.
     So the caller assigns what comes back onto the copy it is holding (the
     card in `lesson.queue`, the phrase the sheet was opened with), which is
     the same fix in a different shape: repaint the card you are looking at,
     don't re-render underneath yourself. */
  keepNote(phraseID, { question, answer }) {
    if (!answer?.trim()) return null;
    const note = { id: uid(), question: question ?? "", answer, keptAt: new Date().toISOString() };
    this.notes[phraseID] = [...(this.notes[phraseID] ?? []), note];
    this.saveNotes();
    return note;
  },

  notesFor(phraseID) {
    return this.notes[phraseID] ?? [];
  },

  forgetNote(phraseID, noteID) {
    const kept = (this.notes[phraseID] ?? []).filter((note) => note.id !== noteID);
    // An empty list is a deleted key, the same way an empty override is.
    if (kept.length) this.notes[phraseID] = kept;
    else delete this.notes[phraseID];
    this.saveNotes();
    return kept;
  },

  setReplies(phraseID, replies) {
    const list = Array.isArray(replies) ? replies : [];
    if (list.length) this.replies[phraseID] = list;
    else delete this.replies[phraseID];
    this.saveReplies();
    return list;
  },

  /* A re-imagined keyword scene.

     Ported from Xerra, where it takes an id and mutates the phrase in the
     library. Here it takes the phrase *object* instead, because a course
     phrase is code: `updatePhrase` already knows how to write one as an
     override and a custom one in place, so the scene goes through it rather
     than through a store of its own. Mutating the object matters for the same
     reason it does over there — the lesson holds decorated copies in
     `lesson.queue`, so the card you re-imagined would otherwise carry on
     showing the scene it was rendered with.

     It writes both halves together because they are one mnemonic — a new scene
     hung off the old sound bridge is a riddle whose answer has moved. A blank
     `sounds` is allowed and clears it; a blank `picture` is refused, since that
     would leave the card with a bridge and nothing on the end of it. */
  setPicture(phrase, { sounds, picture }) {
    if (!phrase || !picture?.trim()) return null;
    phrase.sounds = sounds?.trim() || null;
    phrase.picture = picture.trim();
    this.updatePhrase(phrase);
    return phrase;
  },

  repliesFor(phraseID) {
    return this.replies[phraseID] ?? [];
  },

  addPhrase(phrase) {
    const saved = {
      id: uid(),
      language: COURSE_LANGUAGE,
      createdAt: new Date().toISOString(),
      text: "",
      translation: "",
      situation: null,
      usageNote: null,
      focusNote: null,
      sounds: null,
      picture: null,
      ...phrase,
    };
    this.customPhrases.push(saved);
    this.saveCustom();
    return saved;
  },

  /* One save path for both kinds of phrase. A custom one is rewritten in
     place; a course one becomes an override holding just the changed fields,
     so "reset" is a delete and an untouched phrase carries no storage at all. */
  updatePhrase(phrase) {
    if (this.isCourse(phrase.id)) {
      const original = COURSE_PHRASES.find((p) => p.id === phrase.id);
      const changed = {};
      for (const field of EDITABLE) {
        const value = phrase[field] ?? null;
        if (value !== (original[field] ?? null)) changed[field] = value;
      }
      if (Object.keys(changed).length) this.overrides[phrase.id] = changed;
      else delete this.overrides[phrase.id];
      this.saveOverrides();
      return;
    }

    const index = this.customPhrases.findIndex((p) => p.id === phrase.id);
    if (index === -1) return;
    // The star, the kept notes and the replies all live in their own stores
    // keyed by id, so `decorate()` hangs them on and this takes them back off
    // — writing them into the record would keep a stale second copy that
    // export and import would then carry around.
    const { favourite, notes, replies, ...record } = phrase;
    this.customPhrases[index] = record;
    this.saveCustom();
  },

  /** Drop an edit and go back to what content.js says. */
  resetPhrase(phraseID) {
    delete this.overrides[phraseID];
    this.saveOverrides();
  },

  /* All or nothing. The lists are saved first and the audio goes after them:
     the other way round, a full phone kept the card and lost its recordings.
     Returns whether it happened; a refused save is toasted by writeJSON. */
  async removePhrase(phraseID) {
    const fields = ["customPhrases", "attempts", "past", "favourites", "notes", "replies"];
    const before = Object.fromEntries(fields.map((field) => [field, this[field]]));
    const stored = storedStrings([KEYS.phrases, KEYS.attempts, KEYS.past, KEYS.favourites, KEYS.notes, KEYS.replies]);
    const without = (map) => Object.fromEntries(Object.entries(map).filter(([id]) => id !== phraseID));
    const doomed = this.attempts.filter((a) => a.phraseID === phraseID);
    this.attempts = this.attempts.filter((a) => a.phraseID !== phraseID);
    this.customPhrases = this.customPhrases.filter((p) => p.id !== phraseID);
    this.favourites = this.favourites.filter((id) => id !== phraseID);
    this.past = without(this.past);
    this.notes = without(this.notes);
    this.replies = without(this.replies);
    const saved =
      this.saveAttempts() && this.saveCustom() && this.savePast() && this.saveFavourites() && this.saveNotes() && this.saveReplies();
    if (!saved) {
      Object.assign(this, before);
      putBack(stored);
      return false;
    }
    for (const attempt of doomed) await audioStore.deleteRecording(attempt.id).catch(() => null);
    // The drawing of its picture goes with it, like the recordings do.
    await audioStore.deletePicture(phraseID).catch(() => null);
    return true;
  },

  /* The goes that have been let go, one short record per phrase:
       n        how many
       good     how many counted towards level two
       best     the best score among them; first, the earliest
       last     when the latest was made
       streak, missRun   the review ladder as far as the last finished day
       day, missed       the day it stops in, which a kept go may share
       pro      what the pronunciation prizes count, from `awards.since` on
     Nothing else in the app reads an old go, so with this a card's level, its
     place in Review, the prizes and its best score are what they were. */
  past: {},

  savePast() {
    return writeJSON(KEYS.past, this.past);
  },

  /* Every go used to be kept for good, words, sounds and recording, at about
     1 KB each in a store of about 5 MB: a few thousand goes in, the phone was
     full and nothing saved (v89, from Xerra's v190). Now the newest
     ATTEMPTS_KEEP of each phrase are kept. Everything said today stays until
     tomorrow as well: a score may still be on its way. The sound-by-sound
     detail goes after its day (`slimWord`).

     The shorter list is written before the summary, because on a full phone
     nothing fits until it has been. If either is refused, both go back.
     Returns whether it saved the attempts. The recordings are only listed here:
     whoever calls this starts `clearPurgedAudio` once the change is certain,
     which a restore is not until all of it has fitted. */
  prune(phraseIDs = null) {
    const today = localDay();
    const time = (a) => new Date(a.recordedAt).getTime() || 0;
    const fromToday = (a) => time(a) > 0 && localDay(new Date(time(a))) >= today;
    const byPhrase = new Map();
    for (const a of this.attempts) {
      if (phraseIDs && !phraseIDs.includes(a.phraseID)) continue;
      if (!byPhrase.has(a.phraseID)) byPhrase.set(a.phraseID, []);
      byPhrase.get(a.phraseID).push(a);
    }
    const past = { ...this.past };
    const gone = new Set();
    for (const [id, list] of byPhrase) {
      const old = list
        .sort((a, b) => time(b) - time(a))
        .filter((a, i) => i >= ATTEMPTS_KEEP && !fromToday(a))
        .reverse();
      if (!old.length) continue;
      past[id] = old.reduce(foldAttempt, past[id] ?? null);
      for (const a of old) gone.add(a);
    }
    let slimmed = false;
    const attempts = this.attempts
      .filter((a) => !gone.has(a))
      .map((a) => {
        if (fromToday(a) || !a.words?.some((word) => word.phonemes)) return a;
        slimmed = true;
        // A copy: the drill may still be showing this one.
        return { ...a, words: a.words.map(slimWord) };
      });
    if (!gone.size && !slimmed) return false;

    const before = { attempts: this.attempts, past: this.past };
    const stored = storedStrings([KEYS.attempts, KEYS.past]);
    this.attempts = attempts;
    this.past = past;
    if (!(this.saveAttempts() && (!gone.size || this.savePast()))) {
      Object.assign(this, before);
      putBack(stored);
      return false;
    }
    const audio = [...gone].map((a) => a.id).filter(Boolean);
    if (audio.length) writeJSON(KEYS.purgedAudio, [...readJSON(KEYS.purgedAudio, []), ...audio]);
    return true;
  },

  /* The recordings behind them. Listed on disk until they are gone, so one
     the app was closed on is finished at the next start. A go that is in the
     list again, from a backup, keeps its audio. */
  async clearPurgedAudio() {
    if (this.clearingAudio) return; // It reads the list again when it is done.
    this.clearingAudio = true;
    try {
      for (;;) {
        const listed = readJSON(KEYS.purgedAudio, []);
        if (!Array.isArray(listed) || !listed.length) return;
        const here = new Set(this.attempts.map((a) => a.id));
        await audioStore.deleteRecordings(listed.filter((id) => !here.has(id)));
        const done = new Set(listed);
        if (!writeJSON(KEYS.purgedAudio, readJSON(KEYS.purgedAudio, []).filter((id) => !done.has(id)))) return;
      }
    } catch {
      // Still listed; next time.
    } finally {
      this.clearingAudio = false;
    }
  },

  /* Recordings no go points at: one made when the phone was too full to save
     its go, or one whose go was missing from a restored backup. Nothing can
     show or play them, and `clearPurgedAudio` only knows the goes it let go.
     Looked for once, at start (v90).

     Its go may still come back, from a backup or from another tab, and
     deleting is for good. So a leftover is only noted, with the date, and
     deleted at a start LEFTOVER_DAYS later if it has had no go since. A
     history that is missing or can't be read says nothing about what is a
     leftover, so then nothing is noted or deleted. */
  async sweepRecordings() {
    try {
      const keys = await audioStore.recordingKeys();
      const stored = readJSON(KEYS.attempts, null);
      if (storageHealth.frozen || !Array.isArray(stored)) return;
      const known = new Set([...stored, ...this.attempts].map((a) => a?.id));
      const before = readJSON(KEYS.leftoverAudio, null) ?? {};
      const now = Date.now();
      const noted = {};
      const gone = [];
      for (const key of keys) {
        if (known.has(key)) continue;
        // Not a date, or one still to come (the clock was changed): start again.
        const since = Number.isFinite(before[key]) && before[key] <= now ? before[key] : now;
        if (now - since >= LEFTOVER_DAYS * 86400e3) gone.push(key);
        else noted[key] = since;
      }
      if (gone.length) await audioStore.deleteRecordings(gone);
      // Not `writeJSON`: a refusal here is nothing to tell anyone about.
      if (Object.keys(noted).length) localStorage.setItem(KEYS.leftoverAudio, JSON.stringify(noted));
      else localStorage.removeItem(KEYS.leftoverAudio);
    } catch {
      // Next time.
    }
  },

  attemptsFor(phraseID) {
    return this.attempts
      .filter((a) => a.phraseID === phraseID)
      .sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt));
  },

  bestScore(phraseID) {
    const scores = this.attemptsFor(phraseID)
      .map(attemptScore)
      .concat(this.past[phraseID]?.best)
      .filter((s) => typeof s === "number");
    return scores.length ? Math.max(...scores) : null;
  },

  /* Attempts that counted. A scored attempt counts if it passed; an unscored
     one counts on its own, because with no Azure key there is no score to
     judge it by and a card would otherwise never leave level one. A go Azure
     heard nothing in was not said, so it never counts. */
  goodAttempts(phraseID) {
    return (this.past[phraseID]?.good ?? 0) + this.attemptsFor(phraseID).filter((a) => wasHeard(a) && !isMiss(a)).length;
  },

  /** True once the card should be drilled from memory instead of read aloud. */
  recallReady(phraseID) {
    return this.goodAttempts(phraseID) >= RECALL_AFTER;
  },

  /** Good goes still owed before the card turns into a memory question. */
  toRecall(phraseID) {
    return Math.max(0, RECALL_AFTER - this.goodAttempts(phraseID));
  },

  /* Spaced repetition, read off the attempts rather than stored. Ported from
     Xerra in the same shape, and its v133 change with it.

     The history is read a day at a time, oldest first, and climbs a ladder:
     every day she said the card well is a rung up (one day, two, four,
     eight, up to about two months), and a day with a miss in it is two rungs
     down — sixteen days back to four, not back to one. Days rather than goes,
     because four good goes in one sitting are one act of remembering, and
     three bad goes in one sitting are one bad day.

     A miss used to reset the card to tomorrow, and with the score being the
     weakest word, one stubborn sound failed the whole card every time: a
     handful of those came back every day and filled the session. So a card
     missed on three days running is rested — a week out rather than
     tomorrow — because by then daily repetition is not what fixes it. A good
     day ends the run.

     A card never attempted has no review — it is new, and the path is where
     new cards are met. A skipped card (Next, no recording) is not an attempt
     either, so a listen-only pass through a lesson schedules nothing.
     Nothing here ever demotes: level two is `recallReady` and stays whatever
     this says. A typed go in quiet mode is not an attempt and so does not
     count, on the argument that credit in this app means having said it. */
  reviewOf(phraseID) {
    const attempts = this.attemptsFor(phraseID).filter(wasHeard).sort(
      (a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime()
    );
    const past = this.past[phraseID];
    if (!attempts.length && !past?.last) return null;
    /* One verdict per day: a day with any miss in it is a miss day. The goes
       already let go come first, their last day still open. */
    const daysMissed = new Map(past?.day ? [[past.day, past.missed]] : []);
    for (const attempt of attempts) {
      const day = localDay(new Date(attempt.recordedAt));
      daysMissed.set(day, (daysMissed.get(day) ?? false) || isMiss(attempt));
    }
    // The rung reached, 0 to REVIEW_DAYS.length, and miss days running.
    let ladder = { streak: past?.streak ?? 0, missRun: past?.missRun ?? 0 };
    for (const missed of daysMissed.values()) ladder = climb(ladder, missed);
    const { streak, missRun } = ladder;
    const resting = missRun >= REVIEW_REST_AFTER;
    const last = attempts.length ? new Date(attempts[attempts.length - 1].recordedAt).getTime() : past.last;
    const interval = resting ? REVIEW_REST_DAYS : REVIEW_DAYS[Math.max(streak, 1) - 1];
    /* Due at the start of a day, not to the minute: a card said at 06:40 is
       due from midnight, so a session at 06:30 the next morning finds it.
       setDate rather than adding milliseconds, so a clock change cannot
       shift it by an hour. */
    const due = new Date(last);
    due.setHours(0, 0, 0, 0);
    due.setDate(due.getDate() + interval);
    return { last, streak, interval, resting, dueAt: due.getTime() };
  },

  /** Every drillable card whose review has come round, most overdue first. */
  due(now = Date.now()) {
    const today = localDay(new Date(now));
    return this.drillable()
      .filter((phrase) => !this.isAside(phrase.id, today))
      .map((phrase) => ({ phrase, review: this.reviewOf(phrase.id) }))
      .filter(({ review }) => review && review.dueAt <= now)
      .sort((a, b) => a.review.dueAt - b.review.dueAt || a.review.last - b.review.last)
      .map(({ phrase }) => phrase);
  },

  /* What a Review session drills: the most overdue cards, topped up to
     `cap` when fewer than that are due — first with cards already met that
     are not due yet (soonest first, none said today), then with cards never
     tried, at random. Ported from Xerra's v135, where a session of only what
     was due turned out to be the same handful for weeks. Cards put aside are
     left out of all three. The caller shuffles. */
  reviewSession(cap, now = Date.now()) {
    const due = this.due(now);
    const session = due.slice(0, cap);
    if (session.length >= cap) return session;
    const today = localDay(new Date(now));
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    const taken = new Set(session.map((p) => p.id));
    const open = this.drillable().filter((p) => !taken.has(p.id) && !this.isAside(p.id, today));
    const met = open
      .map((phrase) => ({ phrase, review: this.reviewOf(phrase.id) }))
      .filter(({ review }) => review && review.last < midnight.getTime())
      .sort((a, b) => a.review.dueAt - b.review.dueAt)
      .map(({ phrase }) => phrase);
    const fresh = open.filter((p) => this.attemptsFor(p.id).every(attemptScoringFailed) && !this.past[p.id]?.last);
    for (let i = fresh.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
    }
    return [...session, ...met, ...fresh].slice(0, cap);
  },

  /* Put aside: phrase id -> the local day it may come back to Review
     (YYYY-MM-DD). A card shown in a Review session is put aside when it is
     shown and taken back out when she says it, so the only cards left aside
     are the ones looked at and not spoken — typed in quiet mode, or passed
     with Next. Before this, those were never filed, stayed due, and the next
     session was the same ten again. Stored, because it is a thing she did
     rather than something read off the attempts; in export/import. */
  aside: {},

  loadAside(data) {
    const today = localDay();
    this.aside = {};
    for (const [id, day] of Object.entries(data && typeof data === "object" ? data : {})) {
      if (typeof day === "string" && day > today) this.aside[id] = day;
    }
    this.saveAside();
  },

  saveAside() {
    writeJSON(KEYS.reviewAside, this.aside);
  },

  isAside(phraseID, today = localDay()) {
    const day = this.aside[phraseID];
    return Boolean(day && day > today);
  },

  /** Has this card had a go today? One that has is not put aside when it is
      shown again: its own result already says when it is due. */
  saidToday(phraseID, now = Date.now()) {
    const today = localDay(new Date(now));
    return this.attempts.some(
      (a) => a.phraseID === phraseID && !attemptScoringFailed(a) && localDay(new Date(a.recordedAt)) === today
    );
  },

  setAside(phraseIDs, days = REVIEW_ASIDE_DAYS) {
    const until = dayPlus(localDay(), days);
    for (const id of phraseIDs) this.aside[id] = until;
    this.saveAside();
  },

  recordAttempt(attempt) {
    if (this.aside[attempt.phraseID]) {
      delete this.aside[attempt.phraseID];
      this.saveAside();
    }
    this.attempts.push(attempt);
    if (this.prune([attempt.phraseID])) this.clearPurgedAudio();
    else this.saveAttempts();
  },

  updateAttempt(attempt) {
    const index = this.attempts.findIndex((a) => a.id === attempt.id);
    if (index === -1) return;
    this.attempts[index] = attempt;
    this.saveAttempts();
  },

  async removeAttempt(attemptID) {
    // The list first, the audio after, as in `removePhrase`.
    const before = this.attempts;
    this.attempts = this.attempts.filter((a) => a.id !== attemptID);
    if (!this.saveAttempts()) {
      this.attempts = before;
      return;
    }
    await audioStore.deleteRecording(attemptID).catch(() => null);
  },

  exportJSON() {
    return JSON.stringify(
      {
        // Which app wrote it, so a sister app's file is refused (Codex's review).
        app: BACKUP_APP,
        format: BACKUP_FORMAT,
        exportedAt: new Date().toISOString(),
        customPhrases: this.customPhrases,
        attempts: this.attempts,
        // The goes older than the newest five of each phrase, summed up.
        past: this.past,
        favourites: this.favourites,
        overrides: this.overrides,
        notes: this.notes,
        replies: this.replies,
        progress: { lessons: progress.lessons, streak: progress.streak },
        // Not a phrase and not an attempt, but it is what the Sobre mí cards
        // were made out of: restore a backup without it and the assistant
        // starts the life story over, asking what it has already been told.
        aboutMe: aboutMe.turns,
        // Study minutes, the matching tallies and the prizes won, with dates.
        awards: awards.data,
        // Which stories have been read, and the best score on each.
        stories: stories.results,
        // Review cards she looked at and did not say, and when they return.
        reviewAside: this.aside,
      },
      null,
      2
    );
  },

  /** Read a backup without touching anything: the parsed file, or a thrown
      reason. Settings shows its counts before `importJSON` commits it. */
  parseBackup(text) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error("That file isn't JSON.");
    }
    const problem = backupProblem(parsed);
    if (problem) throw new Error(problem);
    return parsed;
  },

  /* All or nothing (from Xerra's v181–v182). Every `debolingo.*` key is copied
     first; if any write fails part way — a full phone, mostly — every
     `debolingo.*` key is cleared (a key the import created can hold the room
     the old data needs), the copy goes back and is read back, and
     RestoreFailed is thrown; Settings then reloads so memory matches disk. */
  importJSON(text) {
    const parsed = typeof text === "string" ? this.parseBackup(text) : text;
    const mine = () => {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith("debolingo.")) keys.push(key);
      }
      return keys;
    };
    const snapshot = Object.fromEntries(mine().map((key) => [key, localStorage.getItem(key)]));
    const failuresBefore = storageHealth.failures;
    try {
      this.applyBackup(parsed);
    } catch (error) {
      storageHealth.failures += 1;
      storageHealth.lastError = error;
    }
    if (storageHealth.failures === failuresBefore) {
      this.clearPurgedAudio();
      return;
    }
    storageHealth.frozen = true;
    for (const key of mine()) localStorage.removeItem(key);
    const lost = putBack(snapshot).map((key) => key.replace("debolingo.", ""));
    if (lost.length) {
      throw new RestoreFailed(`The phone ran out of room part way, and ${lost.join(", ")} could not be put back.`);
    }
    throw new RestoreFailed("The phone ran out of room part way, so nothing was changed.");
  },

  applyBackup(parsed) {
    /* The old history goes before anything is written: on a full phone nothing
       fits beside it. `importJSON` has the copy that puts it back. */
    localStorage.removeItem(KEYS.attempts);
    this.customPhrases = Array.isArray(parsed.customPhrases) ? parsed.customPhrases : [];
    this.attempts = Array.isArray(parsed.attempts) ? parsed.attempts : [];
    // Older backups predate stars and edits; absent is empty, not an error.
    this.favourites = Array.isArray(parsed.favourites) ? parsed.favourites : [];
    this.overrides = parsed.overrides && typeof parsed.overrides === "object" ? parsed.overrides : {};
    this.notes = parsed.notes && typeof parsed.notes === "object" ? parsed.notes : {};
    this.replies = parsed.replies && typeof parsed.replies === "object" ? parsed.replies : {};
    // Absent in a backup taken before older goes were folded up: they are all there.
    this.past = cleanPast(parsed.past);
    // Before the goes are folded: which of them the prizes count hangs on its date.
    awards.replace(parsed.awards ?? {});
    this.saveCustom();
    // A long history is shortened before it is written: it must fit too.
    this.savePast();
    if (!this.prune()) this.saveAttempts();
    this.saveFavourites();
    this.saveOverrides();
    this.saveNotes();
    this.saveReplies();
    aboutMe.replace(Array.isArray(parsed.aboutMe) ? parsed.aboutMe : []);
    stories.replace(parsed.stories ?? {});
    // Absent in a backup taken before cards could be put aside; not an error.
    this.loadAside(parsed.reviewAside);
    if (parsed.progress) {
      progress.lessons = parsed.progress.lessons ?? {};
      progress.streak = parsed.progress.streak ?? { count: 0, lastDay: null };
      progress.save();
    }
  },
};

// ----------------------------------------------------------------- stories
//
/* How each story went: the best score, how many questions it has, how many
   times it has been read and when. Keyed by story id the way progress is
   keyed by lesson id — the stories themselves are code in content.js, so
   this is the one thing about them that is data. A story counts as read once
   its questions have all been answered, whatever the score; the best is
   what the list shows beside it. */
export const stories = {
  results: {},

  load() {
    this.replace(readJSON(KEYS.stories, {}));
  },

  save() {
    writeJSON(KEYS.stories, this.results);
  },

  /** Take a stored or imported shape, forgivingly — an older backup has none. */
  replace(data) {
    this.results = {};
    const entries = data && typeof data === "object" ? data : {};
    for (const [id, r] of Object.entries(entries)) {
      if (!r || typeof r !== "object") continue;
      this.results[id] = {
        best: Number(r.best) || 0,
        of: Number(r.of) || 0,
        times: Number(r.times) || 0,
        lastAt: typeof r.lastAt === "string" ? r.lastAt : null,
      };
    }
    this.save();
  },

  isRead(id) {
    return Boolean(this.results[id]);
  },

  /** Record a finished story. Returns the entry, with `improved` set when the
      best moved, so the page can say so. */
  record(id, score, of) {
    const entry = this.results[id] ?? { best: 0, of, times: 0, lastAt: null };
    const improved = entry.times === 0 || score > entry.best;
    if (improved) entry.best = score;
    entry.of = of;
    entry.times += 1;
    entry.lastAt = new Date().toISOString();
    this.results[id] = entry;
    this.save();
    return { ...entry, improved };
  },
};

// ---------------------------------------------------------------- about me
//
/* The English conversation the Sobre mí cards are written from: the
   assistant's questions and Deb's answers, in the order they happened.
 
   Persisted, unlike the card chat panel's history, and that is the whole
   difference between the two. A card chat is a study aside that dies with the
   panel. This one is the material the cards are built from, so it has to
   survive finishing a lesson and coming back, a reload and the weekly
   reinstall — and it is what stops the assistant asking about her job twice.
 
   Kept whole here and trimmed only when sent, so a conversation that ran for
   months still reads back in full on the page. */

export const aboutMe = {
  turns: [],

  load() {
    const stored = readJSON(KEYS.aboutMe, null);
    this.turns = Array.isArray(stored?.turns) ? stored.turns : [];
  },

  save() {
    writeJSON(KEYS.aboutMe, { turns: this.turns });
  },

  add(role, text) {
    const turn = { role: role === "assistant" ? "assistant" : "learner", text: String(text ?? "").trim() };
    if (!turn.text) return null;
    this.turns.push(turn);
    this.save();
    return turn;
  },

  replace(turns) {
    this.turns = turns
      .filter((turn) => turn && typeof turn === "object" && typeof turn.text === "string")
      .map((turn) => ({ role: turn.role === "assistant" ? "assistant" : "learner", text: turn.text }));
    this.save();
  },

  clear() {
    this.turns = [];
    this.save();
  },

  /** Has Deb actually said anything, as opposed to just been asked? */
  get answered() {
    return this.turns.some((turn) => turn.role === "learner");
  },
};

// ----------------------------------------------------------------- progress
//
// Which lessons are done, and the daily streak. A lesson counts as completed
// the moment its last phrase is passed; repeating a lesson keeps the best
// average score. The streak counts consecutive local days with at least one
// completed lesson.

export const progress = {
  lessons: {},
  streak: { count: 0, lastDay: null },

  load() {
    const stored = readJSON(KEYS.progress, {});
    this.lessons = stored.lessons ?? {};
    this.streak = stored.streak ?? { count: 0, lastDay: null };
  },

  save() {
    writeJSON(KEYS.progress, { lessons: this.lessons, streak: this.streak });
  },

  isDone(lessonId) {
    return Boolean(this.lessons[lessonId]);
  },

  /**
   * Record a finished lesson. Returns { streakGrew } so the completion
   * screen knows whether to celebrate the flame.
   */
  completeLesson(lessonId, averageScore) {
    const entry = this.lessons[lessonId] ?? { completedAt: null, best: null, times: 0 };
    entry.completedAt = new Date().toISOString();
    entry.times += 1;
    if (averageScore != null && (entry.best == null || averageScore > entry.best)) {
      entry.best = Math.round(averageScore);
    }
    this.lessons[lessonId] = entry;

    const today = localDay();
    const yesterday = localDay(new Date(Date.now() - 86400000));
    let streakGrew = false;
    if (this.streak.lastDay !== today) {
      this.streak.count = this.streak.lastDay === yesterday ? this.streak.count + 1 : 1;
      this.streak.lastDay = today;
      streakGrew = true;
    }

    this.save();
    return { streakGrew };
  },

  /** The live streak — zero if the chain is already broken. */
  currentStreak() {
    const today = localDay();
    const yesterday = localDay(new Date(Date.now() - 86400000));
    if (this.streak.lastDay === today || this.streak.lastDay === yesterday) {
      return this.streak.count;
    }
    return 0;
  },

  /** True if today's lesson is still owed — drives the home-screen nudge. */
  owedToday() {
    return this.streak.lastDay !== localDay();
  },
};

// ------------------------------------------------------------------- awards
//
/* Challenges and prizes. Deb is competitive, and the ask was somewhere to
   compete with herself: a week with six days of study in it, a month with no
   more than four missed, a pronunciation score over 70, 80, 90 and 100, and a
   matching game that keeps count. Three things live here and nothing else:

   - `study`: seconds of study per local day. The one thing written as it
     happens (app.js ticks it while a drill or a round of Match is on screen
     and she is touching the phone). Whether a day counts, a week is won or a
     month is won is *computed* from it, never stored — the same arrangement as
     `reviewOf` over the attempts, and for the same reason: a stored verdict
     drifts from the facts it was made from.
   - `match`: the matching game's lifetime tallies. Pairs matched is the number
     the prizes are read off; rounds, perfect rounds and the best time are
     there to be beaten.
   - `earned`: prize id → when it was won. This record exists so a prize is
     celebrated once and the cabinet can say when; whether it *has* been won
     is always recomputable, so a lost record costs the date and nothing else.

   The week and the month are calendar ones — Monday to Sunday, 1st to last —
   rather than rolling windows, because a target she can see coming is what
   makes it a challenge, and one shot per period is what makes winning it
   mean something. `WEEK_STARTS` is the one place Monday is decided. Ten
   minutes is her own number; a lesson is about five, so a day is two lessons,
   or one and the review. The flame on the home page is a different thing and
   deliberately still is: it counts finished lessons, as it always has. */

export const DAY_DONE_SECONDS = 10 * 60;
export const WEEK_NEEDS = 6; // days out of seven
export const MONTH_MISSES = 4; // days a winning month may skip
export const SEASON_MONTHS = 3; // winning months in a row for the rung above
export const WEEK_STARTS = 1; // Monday, as Date#getDay counts
export const PRO_TIERS = [70, 80, 90, 100]; // Azure's blended score, one attempt
export const MATCH_TIERS = [50, 100, 250, 500]; // pairs matched, lifetime
const STUDY_KEEP_DAYS = 400; // enough for a year of months and a little over

/** A YYYY-MM-DD shifted by n local days. */
export function dayPlus(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return localDay(new Date(y, m - 1, d + n));
}

/** The Monday (see WEEK_STARTS) on or before a day. */
export function weekStart(day) {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = new Date(y, m - 1, d).getDay();
  return dayPlus(day, -((weekday - WEEK_STARTS + 7) % 7));
}

function monthKey(day) {
  return day.slice(0, 7);
}

function daysInMonth(key) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}

export function monthPlus(key, n) {
  const [y, m] = key.split("-").map(Number);
  return localDay(new Date(y, m - 1 + n, 1)).slice(0, 7);
}

export const awards = {
  study: {},
  match: { total: 0, rounds: 0, perfect: 0, bestTime: null, bests: {} },
  /* Build, the sentence game: sentences built without Show me, rounds, and
     rounds with no miss. Additive — an older backup has none and reads as 0. */
  build: { total: 0, rounds: 0, perfect: 0 },
  earned: {},
  /* The day the counting started: the first day this ran, or the day a
     backup without one is restored. Nothing before it counts — an Azure 85
     from last month lights no medal — because the ask was to start from
     today, and a cabinet with prizes in it on day one is not a challenge. */
  since: null,

  load() {
    this.replace(readJSON(KEYS.awards, {}));
  },

  save() {
    writeJSON(KEYS.awards, this.data);
  },

  get data() {
    return { study: this.study, match: this.match, build: this.build, earned: this.earned, since: this.since };
  },

  /** Take a stored or imported shape, forgivingly — an older backup has none. */
  replace(data) {
    const study = data?.study && typeof data.study === "object" ? data.study : {};
    this.study = {};
    for (const [day, seconds] of Object.entries(study)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof seconds === "number" && seconds > 0) this.study[day] = seconds;
    }
    const build = data?.build && typeof data.build === "object" ? data.build : {};
    this.build = {
      total: Number(build.total) || 0,
      rounds: Number(build.rounds) || 0,
      perfect: Number(build.perfect) || 0,
    };
    const match = data?.match && typeof data.match === "object" ? data.match : {};
    this.match = {
      total: Number(match.total) || 0,
      rounds: Number(match.rounds) || 0,
      perfect: Number(match.perfect) || 0,
      bestTime: typeof match.bestTime === "number" ? match.bestTime : null,
      bests: Object.fromEntries(
        Object.entries(match.bests && typeof match.bests === "object" ? match.bests : {})
          .filter(([mode, s]) => /^(read|listen)-\d+$/.test(mode) && typeof s === "number")
      ),
    };
    this.since = /^\d{4}-\d{2}-\d{2}$/.test(data?.since ?? "") ? data.since : localDay();
    /* A prize dated before the counting started cannot have been won. The
       first build granted old Azure scores with their real dates before
       `since` existed, and a filter on what is *pending* never reached what
       was already written — so the cabinet read August on a feature that
       started in October. Dropped here, on every load, so a backup from
       that build is cleaned the same way. Weeks and months are dated when
       they are granted and are never before `since`. */
    this.earned = {};
    const earned = data?.earned && typeof data.earned === "object" ? data.earned : {};
    for (const [id, at] of Object.entries(earned)) {
      const when = new Date(at);
      if (!Number.isNaN(when.getTime()) && localDay(when) >= this.since) this.earned[id] = at;
    }
    for (const day of Object.keys(this.study)) if (day < this.since) delete this.study[day];
    this.save();
  },

  /** Attempts recorded since the counting started. */
  counted(attempts = []) {
    return attempts.filter((a) => a?.recordedAt && localDay(new Date(a.recordedAt)) >= this.since);
  },

  /** Seconds of study on to today (or a given day). Old days are let go. */
  addStudy(seconds, day = localDay()) {
    this.study[day] = (this.study[day] ?? 0) + seconds;
    const oldest = dayPlus(day, -STUDY_KEEP_DAYS);
    for (const key of Object.keys(this.study)) if (key < oldest) delete this.study[key];
    this.save();
  },

  secondsOn(day) {
    return this.study[day] ?? 0;
  },

  dayDone(day) {
    return this.secondsOn(day) >= DAY_DONE_SECONDS;
  },

  /** The week a day falls in: its seven days, how many count, and whether
      it is won. `today` is passed in so the page can say which dot is now. */
  weekOf(day = localDay()) {
    const start = weekStart(day);
    const days = Array.from({ length: 7 }, (_, i) => {
      const id = dayPlus(start, i);
      return { day: id, seconds: this.secondsOn(id), done: this.dayDone(id), today: id === day, future: id > day };
    });
    const done = days.filter((d) => d.done).length;
    return { id: `week-${start}`, start, days, done, needs: WEEK_NEEDS, won: done >= WEEK_NEEDS };
  },

  /** The month a day falls in: days done against the number a win needs. */
  monthOf(day = localDay()) {
    const key = monthKey(day);
    const length = daysInMonth(key);
    let done = 0;
    for (let i = 1; i <= length; i += 1) {
      if (this.dayDone(`${key}-${String(i).padStart(2, "0")}`)) done += 1;
    }
    const needs = length - MONTH_MISSES;
    const passed = Number(day.slice(8, 10));
    return { id: `month-${key}`, key, length, done, needs, won: done >= needs, left: length - passed };
  },

  /** How many winning months in a row end at this one — 0 if it isn't won. */
  seasonRun(key) {
    let run = 0;
    let at = key;
    while (this.monthOf(`${at}-01`).won) {
      run += 1;
      at = monthPlus(at, -1);
    }
    return run;
  },

  /** One pair matched in the game. */
  recordPair() {
    this.match.total += 1;
    this.save();
  },

  /** A round finished: how clean it was and how long it took. A best time
      is only a best against rounds of the same kind, so each kind keeps its
      own (`bests`, keyed "read-6", "listen-10"…). `bestTime` was there first
      and is every round's before the choice existed — six pairs, read — so it
      stays the one for that kind rather than being moved. */
  recordRound({ misses, seconds, mode = "read-6" }) {
    this.match.rounds += 1;
    if (!misses) {
      this.match.perfect += 1;
      if (mode === "read-6") {
        if (this.match.bestTime == null || seconds < this.match.bestTime) this.match.bestTime = seconds;
      } else if (this.match.bests[mode] == null || seconds < this.match.bests[mode]) {
        this.match.bests[mode] = seconds;
      }
    }
    this.save();
  },

  /** One sentence put together in Build, unaided. */
  recordBuilt() {
    this.build.total += 1;
    this.save();
  },

  /** A round of Build finished. */
  recordBuildRound({ misses }) {
    this.build.rounds += 1;
    if (!misses) this.build.perfect += 1;
    this.save();
  },

  /** The best clean time for one kind of round, or null. */
  bestFor(mode) {
    return mode === "read-6" ? this.match.bestTime : this.match.bests[mode] ?? null;
  },

  /* Everything won that has not been written down yet, with when it was won.
     Weeks, months and seasons are read off `study`; the pronunciation tiers
     off the attempts' Azure blend, dated by the attempt that first cleared
     them, so a tier reached before this existed is recorded on its real day
     rather than today. app.js grants these silently at boot and with a
     celebration from then on. */
  pending(attempts = [], past = {}, now = new Date()) {
    const found = [];
    const seen = new Set();
    const offer = (id, at) => {
      if (this.earned[id] || seen.has(id)) return;
      seen.add(id);
      found.push({ id, at });
    };
    const nowISO = now.toISOString();

    const weeks = new Set(Object.keys(this.study).map(weekStart));
    for (const start of weeks) {
      const week = this.weekOf(start);
      if (week.won) offer(week.id, nowISO);
    }
    const months = new Set(Object.keys(this.study).map(monthKey));
    for (const key of months) {
      const month = this.monthOf(`${key}-01`);
      if (!month.won) continue;
      offer(month.id, nowISO);
      const run = this.seasonRun(key);
      if (run && run % SEASON_MONTHS === 0) offer(`season-${key}`, nowISO);
    }

    const scored = this.counted(attempts)
      .filter((a) => typeof a.overall === "number")
      .sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
    for (const tier of PRO_TIERS) {
      // The goes already let go are older than the ones kept, phrase by phrase.
      const firsts = Object.values(past).map((p) => p.pro?.tiers[tier]?.[1]);
      firsts.push(new Date(scored.find((a) => a.overall >= tier)?.recordedAt ?? NaN).getTime());
      const first = Math.min(...firsts.filter(Number.isFinite));
      if (Number.isFinite(first)) offer(`pro-${tier}`, new Date(first).toISOString());
    }

    for (const tier of MATCH_TIERS) {
      if (this.match.total >= tier) offer(`match-${tier}`, nowISO);
    }

    return found.sort((a, b) => new Date(a.at) - new Date(b.at));
  },

  grant(id, at = new Date().toISOString()) {
    if (this.earned[id]) return false;
    this.earned[id] = at;
    this.save();
    return true;
  },

  /** Best blended Azure score ever, and how many attempts cleared each tier. */
  proSummary(attempts = [], past = {}) {
    const scores = this.counted(attempts).map((a) => a.overall).filter((s) => typeof s === "number");
    const old = Object.values(past).map((p) => p.pro).filter(Boolean);
    const best = [...scores, ...old.map((p) => p.best)].reduce((a, b) => Math.max(a ?? b, b), null);
    const counts = Object.fromEntries(
      PRO_TIERS.map((tier) => [
        tier,
        scores.filter((s) => s >= tier).length + old.reduce((sum, p) => sum + (p.tiers[tier]?.[0] ?? 0), 0),
      ])
    );
    return { best, counts };
  },
};

// ----------------------------------------------------------------- settings

const DEFAULT_SETTINGS = {
  azureKey: "",
  azureRegion: "northeurope",
  azureVoice: "es-ES-ElviraNeural",
  assistantEndpoint: "",
  assistantPasscode: "",
  slowRate: 0.65,
  showTranslationUpFront: true,
  recallMode: true,
  // The dot-or-line question on the El pasado lessons. Cards elsewhere carry
  // no shape, so switching it off only quiets those lessons.
  aspectGate: true,
  // Quiet mode: the lesson with the speaking taken off it — a box you write
  // the answer into where the record button was. See `quietNow` in app.js.
  quietMode: false,
  // Match: how many pairs a round, and whether the Spanish is read or only
  // heard. See `startMatch`.
  matchPairs: 6,
  matchListen: false,
};

export const settings = {
  ...DEFAULT_SETTINGS,

  load() {
    Object.assign(this, DEFAULT_SETTINGS, readJSON(KEYS.settings, {}));
    // A saved voice that's no longer offered (the retired es-MX experiments)
    // falls back to the default rather than lingering invisibly.
    if (!VOICES.some((v) => v.id === this.azureVoice)) {
      this.azureVoice = DEFAULT_SETTINGS.azureVoice;
    }
  },

  save() {
    const { load, save, hasAzure, hasAssistant, ...data } = this;
    writeJSON(KEYS.settings, data);
  },

  get hasAzure() {
    return Boolean(this.azureKey?.trim() && this.azureRegion?.trim());
  },

  get hasAssistant() {
    return Boolean(this.assistantEndpoint?.trim() && this.assistantPasscode?.trim());
  },
};

// Course voices — Castilian only, to match the focusNotes (Spain 'th',
// soft d's, vosotros-free politeness). If Deb's target ever shifts to Latin
// American Spanish, the content needs rewriting first; add voices then.
export const VOICES = [
  { id: "es-ES-ElviraNeural", name: "Elvira", detail: "Spain · Female" },
  { id: "es-ES-AlvaroNeural", name: "Álvaro", detail: "Spain · Male" },
];

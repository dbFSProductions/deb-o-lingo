// The drill: starting a lesson or a practice queue, loading a card, the card itself, level two, the past-tense gate, recording, the banner and the lesson's end.

import { COURSE_LANGUAGE } from "./content.js";
import {
  library, settings, progress, audioStore, uid, RECALL_AFTER, attemptScore, ASPECTS, aspectOf,
  aspectChoices, awards, localDay,
} from "./store.js";
import { Recorder, analyse } from "./audio.js";
import { speech, browserSpeech, scoring } from "./speech.js";
import {
  PASS_GREAT, PASS_OK, PLAY_SVG, autosize, reviewToday, closeSheet, esc, flameSVG, noVoice, parrotSVG, player,
  sayAloud, scoreColour, shuffle, state, stopEverything, toast, view,
} from "./core.js";
import { render } from "./app.js";
import { cardChatPanel, chatContext, notesBlock } from "./ask.js";
import { editPhrase } from "./phrases.js";
import { pictureBlock, wirePicture } from "./pictures.js";
import { checkAwards, confettiHTML } from "./prizes.js";
import { checkTyped, typeBox, typedVerdict } from "./quiet.js";
import { fetchReplies, repliesBlock, wireReplies } from "./replies.js";
import { drawCanvases, intonationScore, renderComparison, wireComparison } from "./score.js";

export function startLesson(lesson) {
  stopEverything();
  state.lesson = {
    id: lesson.id,
    title: lesson.title,
    color: lesson.unit.color,
    colorDark: lesson.unit.colorDark,
    // Through decorate() so an edited course phrase drills as edited.
    queue: lesson.phrases.map((p) => library.decorate({ language: COURSE_LANGUAGE, ...p })),
    index: 0,
    results: [],
    practice: false,
  };
  state.stage = "drill";
  loadPhrase();
}

/* Repaso draws from everything drillable — the whole course and Deb's own
   cards. It used to be limited to lessons already completed; with nothing
   locked there is nothing to hold back. */
export function startPractice(queueOverride = null, { title = "Repaso", review = false } = {}) {
  stopEverything();
  const pool = queueOverride ?? shuffle(library.drillable()).slice(0, 7);
  if (!pool.length) {
    toast("Nothing to practise yet.");
    return;
  }
  state.lesson = {
    id: "practice",
    title,
    color: "var(--blue)",
    colorDark: "var(--blue-dark)",
    queue: pool,
    index: 0,
    results: [],
    practice: true,
    review,
  };
  state.stage = "drill";
  loadPhrase();
}

/* What is due for review: the most overdue are the ones chosen (see
   `library.due`), then shuffled, so a session does not open on the same cards
   in the same order every time. A practice queue like Repaso's, so nothing
   ticks and the streak is untouched; the attempts it records are what move
   the cards' next review. */
export function startReview() {
  const { cards } = reviewToday();
  if (!cards.length) {
    toast("Nothing to review today — cards come round once you've said them well.");
    return;
  }
  startPractice(shuffle([...cards]), { title: "Review", review: true });
}

// ------------------------------------------------------------------- drill

function currentPhrase() {
  return state.lesson?.queue[state.lesson.index] ?? null;
}

/* Quiet mode: the lesson with the speaking taken off it. Ported from Xerra,
   where it is road mode's mirror; this fork has no road mode, so it is one
   flag read in one place and nothing to be mutually exclusive with. There is
   deliberately no second renderer — `renderDrill` reads this and hides or
   swaps what it has to, so the two shapes cannot drift apart. */
function quietNow() {
  return Boolean(settings.quietMode);
}

/* Deleting a card has to reach the lesson, because the queue holds the phrase
   *objects* (decorated copies at that) rather than their ids: `removePhrase`
   takes the card out of the library and leaves the lesson showing it, with the
   progress bar still counting it — the tap reads as the delete button having
   stopped working. Both delete buttons come through `deletePhrase`.

   The card she is looking at stays the card she is looking at: the index
   follows the current phrase to its new position, and only moves when the
   current phrase is the one being deleted, in which case the next card slides
   into its place. False means there is nothing left to show. */
function dropFromQueue(phraseID) {
  const lesson = state.lesson;
  if (!lesson) return false;
  const at = lesson.queue.findIndex((p) => p.id === phraseID);
  if (at === -1) return false;
  const current = currentPhrase();
  lesson.queue = lesson.queue.filter((p) => p.id !== phraseID);
  if (!lesson.queue.length) return false;
  const stayingPut = current && current.id !== phraseID
    ? lesson.queue.findIndex((p) => p.id === current.id)
    : -1;
  lesson.index = stayingPut === -1 ? Math.min(at, lesson.queue.length - 1) : stayingPut;
  return true;
}

/* The one delete, shared by the phrase sheet and the editor. Deleting the last
   card of a lesson leaves it rather than sitting on an empty drill. */
export async function deletePhrase(phrase) {
  stopEverything();
  const drilling = state.stage === "drill" && Boolean(state.lesson);
  const queued = Boolean(state.lesson?.queue.some((p) => p.id === phrase.id));
  if (!(await library.removePhrase(phrase.id))) return; // Said by the save that failed.
  const carryOn = dropFromQueue(phrase.id);
  closeSheet();
  toast("Card deleted.");
  if (drilling && carryOn) loadPhrase();
  else if (drilling && queued) quitLesson();
  else render();
}

/* ------------------------------------------------------- Review's tasks

   Ported from Xerra's v131, where Review was reported as boring: the same
   cards back, asked the same way every time. The cards have to come round;
   the task does not have to be the same one. So in a Review session each card
   is asked in one of up to three ways, picked at random with the previous
   card's way left out:

   - as its level has it (null): read aloud at level one, from the English at
     level two — what Review always did;
   - "echo": by ear. No Spanish and no English on the card, Listen and Slow
     stay, and she says back what she heard;
   - "answer": one of the card's replies is the prompt — somebody answers her
     with this, so what had she said? Only on a card that has replies, and
     only with level two switched on, since it is a memory question.

   Every one of them ends in a spoken, scored attempt, filed exactly as it
   always was — "listen" for an echo, "recall" or "recall-shown" for an
   answer — so level two and the review schedule read the same history they
   did before. Nothing here is persisted and nothing changes a card's level.

   Only in Review: a lesson on the path is where a card is met. Not in quiet
   mode, which already makes every card a written question. */
function reviewTask(phrase) {
  if (!state.lesson?.review || settings.quietMode) return null;
  const options = [null, "echo"];
  if (settings.recallMode && phrase.replies?.some((r) => r.text?.trim())) options.push("answer");
  const fresh = options.filter((option) => option !== state.lastTask);
  const pool = fresh.length ? fresh : options;
  return pool[Math.floor(Math.random() * pool.length)];
}

/* Take the task off a card that has not been answered yet, and put the card
   back to what its level says. Quiet mode calls this when it is switched on
   or off mid-card: it has its own way of asking, and a card cannot be asked
   two ways at once. */
function dropTask(phrase) {
  if (!state.task || state.attempt) return;
  state.task = null;
  state.taskReply = null;
  state.taskHint = false;
  state.recall = Boolean(settings.recallMode && library.recallReady(phrase.id));
  state.revealed = !state.recall;
  state.peeked = false;
}

async function loadPhrase() {
  const phrase = currentPhrase();
  state.modelBlob = null;
  state.modelAnalysis = null;
  state.attempt = null;
  state.attemptBlob = null;
  state.attemptAnalysis = null;
  state.banner = null;
  state.showTranslation = settings.showTranslationUpFront;
  state.recall = Boolean(settings.recallMode && phrase && library.recallReady(phrase.id));
  state.revealed = !state.recall;
  state.peeked = false;
  state.pictured = false;
  state.aspectChoice = null;
  state.typed = null;
  /* What the card has earned, kept apart from how it is about to be asked:
     a task below may lay a question over a level-one card or take one off a
     level-two card, and `announceLevelUp` must not mistake either for a
     change of level. */
  state.levelTwo = state.recall;
  state.task = null;
  state.taskReply = null;
  state.taskHint = false;
  const task = phrase ? reviewTask(phrase) : null;
  if (phrase) state.lastTask = task;
  /* Shown in Review is put aside until she says it: recording takes it back
     out (`recordAttempt`), so what stays aside is a card typed in quiet mode
     or passed with Next — which used to stay due and fill the next session
     with the same ten. See `library.aside`. */
  // Not when it is shown again after a go today (Edit does that): the go decides its day.
  if (phrase && state.lesson?.review && !library.saidToday(phrase.id)) library.setAside([phrase.id]);
  if (task === "echo") {
    state.task = "echo";
    state.recall = false;
    state.revealed = false;
  } else if (task === "answer") {
    const replies = phrase.replies.filter((r) => r.text?.trim());
    state.task = "answer";
    state.taskReply = replies[Math.floor(Math.random() * replies.length)];
    state.recall = true;
    state.revealed = false;
  }
  scoring.lastError = null;
  window.scrollTo(0, 0);
  if (!phrase) return render();

  state.loadingModel = settings.hasAzure && !(await speech.isCached(phrase, settings));
  render();

  /* Guarded even though modelAudio now swallows its own failures: this is the
     one await between showing the spinner and taking it away, and a throw here
     leaves "Generating audio…" on the screen for as long as the card is. */
  let blob = null;
  try {
    blob = await speech.modelAudio(phrase, settings);
  } catch {
    blob = null;
  }
  state.loadingModel = false;
  if (currentPhrase()?.id !== phrase.id) return; // moved on while we waited
  state.modelBlob = blob;
  if (blob) {
    try {
      state.modelAnalysis = await analyse(blob);
    } catch {
      state.modelAnalysis = null;
    }
  }
  if (state.stage !== "drill") return;
  if (!answerStarted()) return render();
  document.getElementById("model-status").innerHTML = modelStatusHtml({ asking: state.recall && !state.revealed, quiet: true });
}

/* Is an answer being written in quiet mode? A repaint would take the box, and
   with it the keyboard, which iOS will not bring back without a tap. */
function answerStarted() {
  const box = document.getElementById("quiet-input");
  return Boolean(box && (box.value || document.activeElement === box));
}

/* The line under Listen: loading, what went wrong, or whose voice it is. */
function modelStatusHtml({ asking, quiet }) {
  const hasModel = Boolean(state.modelBlob);
  if (asking) return "";
  if (state.loadingModel) {
    return `<p class="small muted" style="margin-top:10px"><span class="spinner"></span> Generating audio…</p>`;
  }
  if (hasModel) return "";
  if (settings.hasAzure && speech.lastError) {
    return `<div class="notice bad" style="margin-top:10px">${esc(speech.lastError)}</div>`;
  }
  /* Quiet mode never records, so there is nothing for Azure to compare or
     score and saying so would be answering a question nobody asked. */
  return `<div class="notice" style="margin-top:10px">${
    quiet
      ? "Using the browser voice. The real voices need an Azure key."
      : "Using the browser voice. Comparison and scoring need an Azure key."
  }</div>`;
}

export function renderDrill() {
  const lesson = state.lesson;
  const phrase = currentPhrase();
  if (!lesson || !phrase) {
    state.stage = "path";
    return render();
  }

  // Replacing the view's innerHTML makes iOS Safari clamp the scroll position
  // to the top (e.g. when the Azure score lands mid-read), so put it back.
  const scrollY = window.scrollY;

  const total = lesson.queue.length;
  const filled = lesson.index + (state.banner ? 1 : 0);
  const pct = Math.round((filled / total) * 100);
  /* A repaint can land mid-take (the last go's score, the model audio, Show
     meaning), and the button has to go on saying it is recording. */
  const recording = state.recorder.isRecording;
  // Still being asked: the Spanish, the tip and the model audio are all
  // withheld, because any of the three answers the question.
  const asking = state.recall && !state.revealed;
  /* Quiet mode: the same lesson with the speaking taken off it. The record
     button becomes a box she types into, and — because typing a phrase that
     is printed on the screen is copying — the Spanish is withheld at level one
     as well as at level two. That is the whole of what quiet mode adds to the
     level-two machinery: it makes *every* card a question. */
  const quiet = quietNow();
  /* Quiet mode's own standing question. An attempt already on screen ends it
     the way recording ends a level-two question — if she has said this card,
     it has been answered by the means that actually counts. */
  const typing = quiet && !state.typed && !state.attempt;
  /* "Printing this would answer the question in front of her." Everything
     that waits for a level-two answer waits for a typed one too, and for
     exactly the same reason, so the two flags are read as one from here down. */
  /* Review's two tasks — see `reviewTask`. By ear, the Spanish and its
     English are both withheld and the model audio is the prompt, so unlike
     `asking` this one keeps Listen. An answer card is a memory question like
     any other; it only changes what is printed as the question. */
  const echoing = state.task === "echo" && !state.revealed && !quiet;
  const answering = asking && state.task === "answer" && Boolean(state.taskReply);
  const questioned = asking || typing || echoing;

  /* One switch, flipped from where she is using it: she decides she is
     somewhere she can't speak while already in the lesson, not before she
     started it. It writes the setting, so the mode outlives this card, this
     lesson and this reload. It sits in the lesson bar on the gate screen too,
     so it never jumps. */
  const quietPill = `<button class="mode-toggle quiet-toggle" id="quiet-toggle" aria-pressed="${settings.quietMode}"
            aria-label="${settings.quietMode ? "Leave quiet mode" : "Quiet mode"}"
            title="${settings.quietMode ? "Leave quiet mode" : "Quiet mode"}">Quiet</button>`;
  const wireQuietToggle = () =>
    document.getElementById("quiet-toggle")?.addEventListener("click", () => {
      settings.quietMode = !settings.quietMode;
      settings.save();
      /* Turning it on mid-card puts the question back — the card she was
         reading off the screen becomes one she has to write — which is only
         fair while she hasn't answered yet; `typing` already stands down once
         there's an attempt on screen, so a card she has said stays said.
         Turning it off drops the verdict with the box, since neither is
         anything a spoken lesson shows. */
      state.typed = null;
      dropTask(phrase);
      render();
    });

  /* Dot or line: on a card that carries a shape, the lesson asks Deb to name
     it before it will show her the sentence. The gate never shows Spanish, so
     it stacks cleanly above level two — the card becomes whatever it was going
     to be only after the shape is named. EDIT goes while the question stands
     (the editor prints the sentence she is being asked to think about); the
     quit and the bar stay. */
  const shape = settings.aspectGate ? aspectOf(phrase) : null;
  const gating = Boolean(shape) && !state.aspectChoice;

  if (gating) {
    view.innerHTML = `
      <div class="lesson-top">
        <button class="quit" id="quit" aria-label="Quit lesson">✕</button>
        <div class="bar"><div class="bar-fill" style="width:${pct}%"></div></div>
        ${quietPill}
        <span class="link muted-link" style="visibility:hidden">EDIT</span>
      </div>
      ${aspectGateBody(phrase)}`;
    document.getElementById("quit").onclick = quitLesson;
    wireQuietToggle();
    view.querySelectorAll("[data-aspect]").forEach((button) => {
      button.onclick = () => {
        /* Answering re-renders the whole drill, which is safe here in a way it
           isn't after recording: the gate stands before any attempt exists, so
           there is nothing on screen for a render() to throw away. */
        state.aspectChoice = button.dataset.aspect;
        render();
      };
    });
    window.scrollTo(0, scrollY);
    return;
  }

  /* What is half-written in the quiet box outlives a repaint of the same card
     (the picture hint). */
  const writing = document.getElementById("quiet-input");
  const draft = writing?.dataset.phrase === phrase.id ? writing.value : "";

  view.innerHTML = `
    <div class="lesson-top">
      <button class="quit" id="quit" aria-label="Quit lesson">✕</button>
      <div class="bar"><div class="bar-fill" style="width:${pct}%"></div></div>
      ${quietPill}
      ${
        /* EDIT stays through a quiet-mode question, and that is deliberate.
           It is the lesson's only way into the editor, and the editor is
           where Delete lives for her own cards — hiding it here would take
           the delete off every card in the mode. Level two, which asks the
           same kind of question, has always kept its EDIT for the same
           reason; peeking has never been the thing this app guards against. */
        ""
      }
      <button class="link muted-link" id="drill-edit">EDIT</button>
    </div>

    <p class="instruction">${
      echoing
        ? "By ear — listen, then say it back"
        : answering
        ? "Somebody answers you with this. What had you said?"
        : asking
        ? "From memory — how do you say this?"
        : typing
        ? phrase.translation?.trim()
          ? "Write it in Spanish"
          : "Listen, then write what you hear"
        : (state.recall || state.task) && state.attempt
        ? "Here's the phrase — how close were you?"
        : quiet
        ? "Here's the phrase — how close were you?"
        : "Listen, then say it out loud"
    }</p>

    ${aspectVerdict(shape, state.aspectChoice, questioned)}

    <div class="card drill-card">
      ${
        state.task === "echo"
          ? `<div class="level-badge">Review · by ear</div>`
          : state.task === "answer"
          ? `<div class="level-badge">Review · what did you say?</div>`
          : state.recall
          ? `<div class="level-badge">Level 2 · from memory</div>`
          : ""
      }
      ${
        echoing
          ? `<p class="drill-text recall-prompt">Listen and say it back</p>
             <p class="tiny muted" style="margin:10px 0 0">No words this time. Say what you hear, then you'll see it.</p>`
          : answering
          ? `<div class="reply task-reply">
               <button class="reply-play" id="task-reply-say" aria-label="Listen to the answer">${PLAY_SVG}</button>
               <span class="reply-main">
                 <span class="drill-text recall-prompt" lang="es-ES">${esc(state.taskReply.text)}</span>
                 <span class="drill-translation">${esc(state.taskReply.translation ?? "")}</span>
               </span>
             </div>
             ${
               !phrase.translation?.trim()
                 ? ""
                 : state.taskHint
                 ? `<p class="drill-translation task-hint">You meant: ${esc(phrase.translation)}</p>`
                 : `<button class="link" id="task-hint" style="padding-left:0">Hint: what you meant, in English</button>`
             }
             <p class="tiny muted" style="margin:10px 0 0">Say your line out loud, then you'll see it.</p>`
          : questioned
          ? `<p class="drill-text recall-prompt">${
              /* Normally the English is the question. A card with no English
                 on it can still be asked in quiet mode, though — the model
                 audio is a prompt of its own, and dictation is half of what
                 the mode is for. */
              esc(phrase.translation?.trim() || "Listen and write what you hear")
            }</p>
             ${phrase.situation ? `<p class="drill-translation">${esc(phrase.situation)}</p>` : ""}
             <p class="tiny muted" style="margin:10px 0 0">${
               typing ? "Type it below and you'll see it." : "Say it in Spanish, then you'll see it."
             }</p>`
          : `<p class="drill-text">${drillSpanish(phrase)}</p>
             ${
               state.showTranslation
                 ? `<p class="drill-translation">${esc(phrase.translation)}</p>`
                 : `<button class="link" id="reveal" style="padding-left:0">Show meaning</button>`
             }
             ${
               /* The verb's dictionary form, said quietly — she should know
                  what the -aba is hanging off. Behind showTranslation, since
                  "to work" is half the meaning she asked to hide. */
               phrase.infinitive && state.showTranslation
                 ? `<p class="infinitive-line tiny muted">${esc(phrase.infinitive)}</p>`
                 : ""
             }
             ${
               phrase.focusNote
                 ? `<div class="focus-note"><strong>Tip</strong><span>${esc(phrase.focusNote)}</span></div>`
                 : ""
             }
             ${
               state.peeked
                 ? `<p class="tiny muted" style="margin:10px 0 0">Shown, not remembered — it'll come round again.</p>`
                 : ""
             }`
      }
    </div>

    ${drillPicture(phrase, questioned)}

    ${
      /* Level two withholds Listen: the model audio is the answer. Quiet
         mode's own question does not — at level one she may hear it before
         she writes, which is what makes the same box dictation as well as
         recall. That is the one thing road mode over in Xerra had to refuse
         and this mode doesn't. */
      asking
        ? `<button class="btn btn-big" id="show-me" style="margin-top:0">👀 Show me</button>`
        : `<div class="btn-row">
             <button class="btn btn-primary" id="listen" ${recording ? "disabled" : ""}>🔊 Listen</button>
             <button class="btn" id="slow" ${recording ? "disabled" : ""}>🐢 Slow</button>
           </div>${
             /* By ear is a task, not a wall: the Spanish is one tap away, and
                looking turns the card back into the one she reads aloud. */
             echoing
               ? `<p class="center" style="margin:10px 0 0"><button class="link" id="echo-show">Show the words</button></p>`
               : ""
           }`
    }
    <div id="model-status">${modelStatusHtml({ asking, quiet })}</div>

    ${
      /* The one swap the mode is built on. Everything else here is a thing
         being hidden; this is the thing being replaced. */
      quiet
        ? typing
          ? typeBox(phrase, asking)
          : typedVerdict()
        : `<div class="record-wrap">
      <button class="record${recording ? " recording" : ""}" id="record" aria-label="${recording ? "Stop recording" : "Record"}">
        <span class="record-ring" id="ring"></span>
        <svg viewBox="0 0 24 24" id="record-icon"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3z"/><path d="M19 11a7 7 0 0 1-14 0" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 18v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>
      </button>
      <p class="small muted" id="record-label">${
        state.attempt
          ? "Recorded! Compare below, or tap to try again"
          : asking
          ? "Tap, say it in Spanish, tap again"
          : "Tap, say it, tap again"
      }</p>
    </div>`
    }

    <div id="comparison">${state.attempt ? renderComparison() : ""}</div>

    ${state.banner ? renderBanner() : ""}

    ${drillReplies(phrase, questioned)}
    <div id="drill-notes">${drillNotes(phrase, questioned)}</div>
    ${
      /* Asking about the card she has just said is half of practising it — she
         gets it right and still wants to know what `pone` is doing there. The
         box shows nothing until she types, but the answer it fetches is built
         from the card, so it stays out while a level-two question is standing:
         it would be a way round the question. A typed question is the same
         question. */
      settings.hasAssistant && !questioned ? `<section id="drill-chat" hidden></section>` : ""
    }

    ${
      /* Next on every card, a real button rather than the old muted SKIP link:
         listening without saying is a legitimate way through a lesson, and a
         way past a card should not need hunting for. Last on the page on
         purpose — under the record button it was the easy way out of every
         card; down here it is reachable without being tempting. Filed as
         skipped, so it never counts as a good go. Hidden while a banner is up
         — the banner's own Continue is the next button then. */
      state.banner ? "" : `<button class="btn" id="next" style="width:100%;margin-top:14px">Next →</button>`
    }`;

  // Quiet mode has no Record button, so nothing to stop a take with.
  if ((recording || state.recorder.isStarting) && !document.getElementById("record")) {
    stopEverything();
    setModelButtons(true); // drawn greyed, while it was still recording
  }

  document.getElementById("quit").onclick = quitLesson;

  /* Editing from inside the lesson, for the card you have just heard and
     realised is not how you'd say it. The queue holds decorated copies and the
     model audio is cached by text, so the fixed card has to go back into the
     queue and be reloaded rather than just re-rendered. */
  document.getElementById("drill-edit").onclick = () => {
    stopEverything();
    editPhrase(phrase, (updated) => {
      if (!updated) return;
      lesson.queue = lesson.queue.map((p) => (p.id === updated.id ? updated : p));
      loadPhrase();
    });
  };
  document.getElementById("reveal")?.addEventListener("click", () => {
    state.showTranslation = true;
    render();
  });
  document.getElementById("listen")?.addEventListener("click", () => playModel(1));
  document.getElementById("slow")?.addEventListener("click", () => playModel(settings.slowRate));
  document.getElementById("record")?.addEventListener("click", toggleRecording);
  wireQuietToggle();

  /* Quiet mode's answer. Checking reveals the card the way recording does,
     and for the same reason — she has committed to an answer, so there is
     nothing left to give away. Nothing is filed; `checkTyped` says why. */
  const typeField = document.getElementById("quiet-input");
  const submitTyped = () => {
    const written = typeField.value.trim();
    if (!written) {
      toast("Write your answer, or tap Show me.");
      typeField.focus();
      return;
    }
    state.typed = checkTyped(written, phrase);
    state.revealed = true;
    render();
  };
  if (typeField) {
    typeField.value = draft;
    autosize(typeField);
    typeField.addEventListener("input", () => autosize(typeField));
    /* One phrase, one line: Enter is Check. Shift+Enter still breaks a line,
       for the rare card that runs to two. */
    typeField.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        submitTyped();
      }
    });
  }
  document.getElementById("quiet-check")?.addEventListener("click", submitTyped);
  /* Giving up on a quiet card. It reveals without marking anything, so there
     is no verdict to print — and it only sets `peeked` where that word means
     something, which is on a card that was a memory question. */
  document.getElementById("quiet-show")?.addEventListener("click", () => {
    state.typed = { shown: true };
    state.revealed = true;
    if (state.recall) state.peeked = true;
    render();
    playModel(1);
  });
  /* Another go at the same card. Clearing `typed` is what puts the question
     back at level one; at level two the reveal has to be undone as well, so
     the model audio is withheld again and level two's own Show me returns.
     `peeked` is left as it was — a card she looked at before writing it was
     still looked at. */
  document.getElementById("quiet-again")?.addEventListener("click", () => {
    state.typed = null;
    if (state.recall) state.revealed = false;
    render();
    document.getElementById("quiet-input")?.focus();
  });

  /* The picture, asked for rather than shown. Re-rendering is safe here for
     the same reason it is safe on a gate: while the question is standing there
     is no attempt on the screen for a render() to throw away. */
  document.getElementById("picture-hint")?.addEventListener("click", () => {
    state.pictured = true;
    render();
  });
  /* Review's tasks. Both re-render, which is safe for the reason it is safe
     on the shape gate: while the question stands there is no attempt on the
     screen for a render() to throw away. */
  document.getElementById("echo-show")?.addEventListener("click", () => {
    state.revealed = true;
    render();
  });
  document.getElementById("task-hint")?.addEventListener("click", () => {
    state.taskHint = true;
    render();
  });
  document.getElementById("task-reply-say")?.addEventListener("click", (event) => {
    sayAloud(event.currentTarget, state.taskReply?.text ?? "", "Couldn't play that reply.");
  });
  document.getElementById("show-me")?.addEventListener("click", () => {
    state.revealed = true;
    state.peeked = true;
    render();
    playModel(1);
  });
  document.getElementById("next")?.addEventListener("click", () => {
    stopEverything();
    advance({ skipped: true, score: null });
  });
  document.getElementById("banner-retry")?.addEventListener("click", () => {
    stopEverything();
    state.attempt = null;
    state.attemptBlob = null;
    state.attemptAnalysis = null;
    state.banner = null;
    window.scrollTo(0, 0);
    render();
  });
  document.getElementById("banner-continue")?.addEventListener("click", () => {
    stopEverything();
    advance({ skipped: false, score: state.attempt ? attemptScore(state.attempt) : null });
  });

  wirePicture(view, phrase);

  wireReplies(view.querySelector(".drill-replies"), phrase.replies ?? [], () => phrase);

  /* Fetching them mid-lesson. The card is repainted in place rather than
     through render(), which would take the attempt she is looking at off the
     screen — and fetchReplies writes them onto the queue's copy of the card,
     so what comes back is on the card being practised, not on a copy of it. */
  document.getElementById("drill-get-replies")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const errorBox = document.getElementById("drill-replies-error");
    button.disabled = true;
    button.innerHTML = `<span class="spinner"></span> Asking…`;
    errorBox.hidden = true;
    try {
      const replies = await fetchReplies(phrase);
      const card = view.querySelector(".drill-replies");
      // Moved on, or the card was edited out from under it, while we waited.
      if (!card || currentPhrase()?.id !== phrase.id) return;
      if (!replies.length) {
        errorBox.className = "notice";
        errorBox.textContent = "Nothing much gets said back to this one.";
        errorBox.hidden = false;
        button.remove();
        return;
      }
      card.innerHTML = repliesBlock(replies);
      wireReplies(card, replies, () => phrase);
    } catch (error) {
      errorBox.className = "notice bad";
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      button.disabled = false;
      button.textContent = "What might they say back?";
    }
  });

  /* The same panel the phrase sheet and the Add tab use, with somewhere to put
     an answer. Keeping one repaints the notes section in place rather than
     re-rendering: a render() here would take the attempt she is looking at off
     the screen, and would throw the conversation away with it. */
  const chatHost = document.getElementById("drill-chat");
  if (chatHost) {
    cardChatPanel(chatHost, "Ask about this card", () => chatContext(phrase), {
      onKeep: ({ question, answer }) => {
        const note = library.keepNote(phrase.id, { question, answer });
        if (!note) return false;
        // The queue holds a decorated copy, so it has to be told as well.
        phrase.notes = library.notesFor(phrase.id);
        document.getElementById("drill-notes").innerHTML = drillNotes(phrase, questioned);
        toast("Kept on the card.");
        return true;
      },
    });
  }

  if (state.attempt) wireComparison();
  drawCanvases();

  window.scrollTo(0, scrollY);
}

/* The picture, and which side of the level-two line it falls on — which is
   neither of the sides everything else in the drill takes.

   At level one it is reference material like the tip, so it waits behind the
   meaning: the scene names the English, and hiding the translation and then
   printing "a fork nailed to a door" would be pointless.

   At level two it is the whole point of the unit. The Spanish is being
   withheld and the picture is the road back to it, so it is offered as a
   button rather than shown — and reaching for it is NOT peeking. Show me hands
   over the answer; the picture makes her produce it, which is the method
   working exactly as intended. So it leaves `peeked` alone, and once she has
   asked, it stays on the card for the rest of the go. */
function drillPicture(phrase, asking) {
  if (!phrase.picture?.trim()) return "";
  if (asking && !state.pictured) {
    return `<button class="btn btn-picture" id="picture-hint" style="width:100%;margin-bottom:12px">🧠 Show me the picture</button>`;
  }
  if (!asking && !state.showTranslation && !state.pictured) return "";
  return `<div class="card picture-card">${pictureBlock(phrase)}</div>`;
}

/* What she'd hear back, and — for a card that hasn't got any — the offer to go
   and find out. The whole course predates the field, and the moment she wants
   them is the moment she has just said the line and wondered what happens
   next, so the offer belongs here and not only on the phrase sheet.

   Two gates, and they are the ones the drill card already uses. Out while the
   meaning is hidden, and out while a level-two question is standing — a
   situation is a clue, but "we're full, about twenty minutes" is the answer to
   the question she is being asked to produce. The offer sits behind the same
   gate as the replies it would fill in: pressing it puts three answers and
   their English on the screen, so it can't be on the near side of a line the
   replies themselves are on the far side of. */
function drillReplies(phrase, asking) {
  if (!state.showTranslation || asking) return "";
  if (phrase.replies?.length) return `<div class="card drill-replies">${repliesBlock(phrase.replies)}</div>`;
  if (!settings.hasAssistant || !phrase.text.trim()) return "";
  return `
    <div class="card drill-replies">
      <button class="btn btn-primary" id="drill-get-replies" style="width:100%">What might they say back?</button>
      <div id="drill-replies-error" class="notice bad" hidden></div>
    </div>`;
}

/* Answers she kept from a chat, printed back under the card. Reference
   material, behind the same two gates: a note about a card quotes it and
   always explains it. */
function drillNotes(phrase, asking) {
  if (!state.showTranslation || asking || !phrase.notes?.length) return "";
  return `<div class="card drill-notes">${notesBlock(phrase.notes)}</div>`;
}

function quitLesson() {
  stopEverything();
  state.lesson = null;
  state.stage = "path";
  render();
}

function advance(result) {
  const lesson = state.lesson;
  lesson.results.push({ phraseId: currentPhrase()?.id, ...result });
  if (lesson.index < lesson.queue.length - 1) {
    lesson.index++;
    loadPhrase();
    return;
  }
  finishLesson();
}

function finishLesson() {
  const lesson = state.lesson;
  const scores = lesson.results.map((r) => r.score).filter((s) => typeof s === "number");
  const average = scores.length
    ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
    : null;

  let streakGrew = false;
  if (!lesson.practice) {
    ({ streakGrew } = progress.completeLesson(lesson.id, average));
  }

  state.celebration = {
    title: lesson.practice ? "¡Repaso completado!" : "¡Lección completada!",
    phrases: lesson.queue.length,
    average,
    streak: progress.currentStreak(),
    streakGrew,
    practice: lesson.practice,
  };
  state.stage = "complete";
  render();
}

function renderBanner() {
  const banner = state.banner;
  const kinds = {
    great: {
      cls: "great",
      head: "¡Genial!",
      sub: "A native would follow you without blinking. Tap Listen again, then You, to hear the two of you back to back.",
    },
    ok: {
      cls: "ok",
      head: "¡Bien!",
      sub: "Solid. Tap Listen again, then You, and listen for what's different — the words or the tune.",
    },
    retry: {
      cls: "retry",
      head: "Casi…",
      sub: "Tap Listen again above, then You, and copy the rhythm.",
    },
    neutral: {
      cls: "neutral",
      head: "How did that feel?",
      sub: "Compare the two waveforms above, then carry on.",
    },
    scoring: {
      cls: "neutral",
      head: "Scoring…",
      sub: "Azure is listening to your attempt.",
    },
  };
  const k = kinds[banner.kind] ?? kinds.neutral;

  /* From memory, the news isn't "your accent was close" — it's whether she
     produced the right words at all, which is what the score and the "Heard:"
     line below actually answer. */
  const recalled = state.recall && banner.kind !== "scoring";
  const head = recalled && !state.peeked && banner.kind === "great" ? "¡De memoria!" : k.head;
  const sub = !recalled
    ? k.sub
    : state.peeked
    ? "You had a look at this one, so it'll come round again. Listen and copy it now."
    : banner.kind === "retry"
    ? "Check the phrase above against what you said — Heard: below tells you what came out."
    : banner.kind === "neutral"
    ? "The phrase is above now. Tap Listen again, then You, and see whether you had it."
    : "Remembered it. Tap Listen again, then You, to check the two against each other.";

  return `
    <div class="banner ${k.cls}">
      <div class="banner-text">
        <div class="banner-head">${head}${banner.score != null ? ` · ${Math.round(banner.score)}` : ""}</div>
        <div class="banner-sub">${sub}</div>
      </div>
      <div class="banner-buttons">
        ${banner.kind === "scoring" ? `<span class="spinner"></span>` : `
        <button class="btn btn-ghost" id="banner-retry">Retry</button>
        <button class="btn btn-primary" id="banner-continue">Continue</button>`}
      </div>
    </div>`;
}

/* Listen. Azure's clip if we have it, the browser's voice if we don't — and a
   word either way when nothing comes out, which is the part that was missing.
   A button that plays no sound and says nothing is indistinguishable from a
   broken one, and on iOS the browser voice fails exactly that way. */
function playModel(rate) {
  const phrase = currentPhrase();
  if (!phrase) return;
  /* Not into an open mic (Codex, on Build's #76; the drill had the same
     gap): the recorder runs with echo cancellation off, so the model on the
     speaker would be recorded and scored as hers. */
  if (state.recorder.isRecording || state.recorder.isStarting) return;
  if (state.modelBlob) {
    player.play(state.modelBlob, { rate }).catch(() => toast("Couldn't play that clip."));
  } else if (browserSpeech.available(phrase.language)) {
    browserSpeech.speak(phrase.text, phrase.language, { rate, onSilent: noVoice });
  } else {
    noVoice();
  }
}

/* Listen and Slow are greyed while the mic is open; a take that is kept
   re-renders the card, and a too-short one hands them back here. */
function setModelButtons(enabled) {
  for (const id of ["listen", "slow"]) {
    const el = document.getElementById(id);
    if (el) el.disabled = !enabled;
  }
}

/* Which take is the latest: counted at each Record (Codex, on the forks'
   port). A take that finishes after a newer one has started is filed and
   scored under its own card, but never put on screen over the newer one. */
let takeSeq = 0;

/* The button and its line are looked up each time they are written to, never
   held: any repaint during the waits below replaces both. */
function paintRecord(recording, text = null) {
  document.getElementById("record")?.classList.toggle("recording", recording);
  const label = document.getElementById("record-label");
  if (label && text != null) label.textContent = text;
}

async function toggleRecording() {
  if (state.recorder.isRecording) {
    clearInterval(state.levelTimer);
    state.levelTimer = null;
    paintRecord(false, "Working on it…");
    /* The card is read before the wait, not after it (Xerra's v182, Codex's
       review): Next or Skip tapped while Stop finished used to file card A's
       take against card B. The question's state and the model's melody are
       A's too. */
    const take = {
      phrase: currentPhrase(),
      asked: state.recall,
      peeked: state.peeked,
      modelPitch: state.modelAnalysis?.pitch ?? null,
      seq: takeSeq,
    };
    const result = await state.recorder.stop();
    if (!result) {
      if (currentPhrase() === take.phrase && take.seq === takeSeq) {
        paintRecord(false, "Too short — try again");
        setModelButtons(true);
      }
      return;
    }
    await handleRecording(result, take);
    return;
  }

  stopEverything();
  state.recorder = new Recorder();
  takeSeq += 1;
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

  paintRecord(true);
  setModelButtons(false);
  state.levelTimer = setInterval(() => {
    const level = state.recorder.level();
    const ring = document.getElementById("ring");
    if (ring) ring.style.transform = `scale(${1 + level * 0.35})`;
    paintRecord(true, `Recording… ${state.recorder.elapsed().toFixed(1)}s`);
  }, 60);
}

async function handleRecording({ blob, duration }, take) {
  const { phrase, asked: wasAsked, peeked } = take;
  if (!phrase) return;
  /* Still on this card? A take finished after Skip, Continue or leaving the
     lesson is filed and scored against its own card, but touches nothing on
     screen. */
  const here = () => state.stage === "drill" && currentPhrase() === phrase;
  // ...and no newer take has been started since this one.
  const latest = () => here() && take.seq === takeSeq;

  // The question is over the moment she has answered it — the phrase, the tip
  // and Listen all come back now so she can check herself against the model.
  if (here()) state.revealed = true;

  const attempt = {
    id: uid(),
    phraseID: phrase.id,
    recordedAt: new Date().toISOString(),
    duration,
    // How it was drilled. Older attempts have no mode; they were all read
    // off the screen, which is what "listen" means.
    mode: !wasAsked ? "listen" : peeked ? "recall-shown" : "recall",
    overall: null,
    accuracy: null,
    fluency: null,
    completeness: null,
    transcript: null,
    words: [],
    engine: "Not scored",
  };

  /* The go counts even if its audio can't be kept: it is still in hand to be
     shown and scored. This used to throw, leaving "Working on it…" for good. */
  try {
    await audioStore.putRecording(attempt.id, blob);
  } catch {
    toast("The phone couldn't keep that recording, so you can't replay it later. The go still counts.", 4500);
  }
  library.recordAttempt(attempt);

  let analysis = null;
  try {
    analysis = await analyse(blob);
  } catch {
    analysis = null;
  }
  const shown = latest();
  if (shown) {
    state.attempt = attempt;
    state.attemptBlob = blob;
    state.attemptAnalysis = analysis;
    state.scoringNow = settings.hasAzure;
    state.banner = settings.hasAzure ? { kind: "scoring", score: null } : { kind: "neutral", score: null };
    render();
  }

  if (!settings.hasAzure) {
    if (shown) announceLevelUp(phrase);
    return;
  }

  const result = await scoring.score(blob, phrase, settings);
  if (!result && scoring.heardNothing(blob)) {
    // Azure ran and heard nothing: kept, but not a good go and no review done.
    attempt.scoringFailed = true;
    library.updateAttempt(attempt);
  }
  /* The score goes to the take on screen, whichever it is: the counter only
     decides whether a *new* take may be put up (Codex, #178 — a retake that
     failed or was too short left this one's score pending for good). */
  if (!here() || state.attempt?.id !== attempt.id) {
    // Moved on: the take is still scored and kept, under its own card. The
    // spinner it raised goes, unless a newer take is being scored.
    if (shown && !state.attempt) state.scoringNow = false;
    if (result) {
      Object.assign(attempt, result);
      attempt.intonation = intonationScore(take.modelPitch, analysis?.pitch);
      library.updateAttempt(attempt);
    }
    return;
  }
  state.scoringNow = false;
  if (result) {
    Object.assign(attempt, result);
    // The melody, against the model she heard: under 60 it costs a little
    // (`attemptScore`). Null
    // when either clip had too little voiced sound, or there was no model
    // to compare with; the score is then the words alone.
    attempt.intonation = intonationScore(take.modelPitch, analysis?.pitch);
    library.updateAttempt(attempt);
    state.attempt = attempt;
    const score = attemptScore(attempt);
    state.banner = {
      kind: score >= PASS_GREAT ? "great" : score >= PASS_OK ? "ok" : "retry",
      score,
    };
  } else {
    state.banner = { kind: "neutral", score: null };
  }
  render();
  if (!attempt.scoringFailed) announceLevelUp(phrase);
  // The pronunciation prizes read Azure's blend off the attempt just saved.
  checkAwards();
}

/* Say so the once, on the go that tips a card over. Silent if the card was
   already a memory question, or if recall is switched off in Settings. */
function announceLevelUp(phrase) {
  if (state.recall || state.levelTwo || !settings.recallMode) return;
  if (library.goodAttempts(phrase.id) !== RECALL_AFTER) return;
  toast("¡Nivel 2! Next time you'll say this one from memory.", 3600);
}

/* The Spanish with its tense machinery lit up. `marked` on an El pasado card
   is the text with the ending — or the auxiliary pair — in [brackets], and it
   renders as a gold highlight on the drill card, so the -aba, the -é or the
   `he ido` is seen on the verb itself rather than only read about in the
   verdict. The brackets must reduce to the text exactly, or the plain text is
   used instead — which is what keeps an edited card showing its edit (the
   override changes `text`, not `marked`) and what makes a typo in the marks
   cost only the highlight. */
function drillSpanish(phrase) {
  const marked = phrase.marked;
  if (marked && marked.replace(/[\[\]]/g, "") === phrase.text) {
    return esc(marked)
      .replace(/\[/g, `<span class="ending-mark">`)
      .replace(/\]/g, "</span>");
  }
  return esc(phrase.text);
}

/* Dot or line, asked before the sentence is on the screen. The card gives her
   the English and the shapes are the whole of what she can do with it — no way
   past the question except answering it, which is the point: the decision has
   to happen before the words do, not after she has already read the ending.

   The endings ride every choice button in bold and the verdict prints them in
   big print, because ending ↔ shape is the association these lessons exist to
   build — this is what's being drilled, not the phrases. The grammar-book term
   stays small and italic underneath: on the screen every time, never the thing
   she is asked for. */
function aspectGateBody(phrase) {
  const choices = aspectChoices(state.lesson?.queue);
  /* Two buttons and the question names them both; the moment a lesson puts the
     present perfect on the table, "Dot in a box, or line?" is literally the
     wrong question — neither answer is on offer — so it widens. */
  const question = choices.length > 2 ? "Which shape?" : "Dot in a box, or line?";
  return `
    <p class="instruction">${question}</p>

    <div class="card drill-card">
      <p class="drill-text recall-prompt">${esc(phrase.translation)}</p>
      <p class="tiny muted" style="margin:10px 0 0">Decide the shape first. The Spanish comes after — with its ending.</p>
    </div>

    <div class="aspect-choices">
      ${choices
        .map((key) => [key, ASPECTS[key]])
        .map(
          ([key, aspect]) => `
        <button class="aspect-choice" data-aspect="${key}">
          <span class="aspect-mark shape-${key}">${aspect.mark}</span>
          <span class="aspect-choice-body">
            <strong>${esc(aspect.label)}</strong>
            <span class="aspect-gloss">${esc(aspect.gloss)}</span>
            <span class="aspect-endings">${esc(aspect.endings)}</span>
            <span class="aspect-term">${esc(aspect.term)}</span>
          </span>
        </button>`
        )
        .join("")}
    </div>`;
}

/* What she picked, what it was, and the ending in big print — directly above
   the sentence, so the page reads shape first, then the words that have it.
   The note is the one part that waits behind a level-two question: it explains
   this particular sentence by quoting Spanish, often the very form she is
   being asked to produce. It comes back the moment the card is revealed. */
function aspectVerdict(shape, choice, asking) {
  if (!shape || !choice) return "";
  const right = choice === shape.key;
  const picked = ASPECTS[choice];
  const mine = picked?.label.toLowerCase() ?? "something else";
  const theirs = shape.label.toLowerCase();
  return `
    <div class="card aspect-verdict ${right ? "right" : "wrong"}">
      <span class="aspect-mark shape-${shape.key}">${shape.mark}</span>
      <span class="aspect-verdict-body">
        <strong>${right ? `Yes — ${esc(theirs)}` : `Not quite — ${esc(theirs)}, not ${esc(mine)}`}</strong>
        <span class="aspect-endings">${esc(shape.endings)}</span>
        <span class="aspect-term">${esc(shape.term)}</span>
        ${asking || !shape.note ? "" : `<span class="aspect-why">${esc(shape.note)}</span>`}
      </span>
    </div>`;
}

// ------------------------------------------------------------- celebration

export function renderComplete() {
  const c = state.celebration;
  if (!c) {
    state.stage = "path";
    return render();
  }

  const today = localDay();
  const minutes = Math.floor(awards.secondsOn(today) / 60);
  const dayDone = awards.dayDone(today);

  view.innerHTML = `
    ${confettiHTML()}
    <div class="complete">
      ${parrotSVG(120)}
      <h1 class="complete-title">${esc(c.title)}</h1>
      <div class="stat-row">
        <div class="stat" style="--stat:var(--blue)">
          <div class="stat-label">Phrases</div>
          <div class="stat-value">${c.phrases}</div>
        </div>
        ${
          c.average != null
            ? `<div class="stat" style="--stat:${scoreColour(c.average)}">
                 <div class="stat-label">Average</div>
                 <div class="stat-value">${c.average}</div>
               </div>`
            : ""
        }
        <div class="stat ${c.streakGrew ? "grew" : ""}" style="--stat:var(--orange)">
          <div class="stat-label">Streak</div>
          <div class="stat-value">${flameSVG()} ${c.streak}</div>
        </div>
        <div class="stat" style="--stat:${dayDone ? "var(--green)" : "var(--gold)"}">
          <div class="stat-label">Today</div>
          <div class="stat-value">${minutes} min${dayDone ? " ✓" : ""}</div>
        </div>
      </div>
      ${c.streakGrew ? `<p class="small" style="color:var(--orange);font-weight:800">Streak extended — see you tomorrow at 6:30.</p>` : ""}
      <button class="btn btn-primary btn-big" id="complete-continue">Continue</button>
    </div>`;

  document.getElementById("complete-continue").onclick = () => {
    state.celebration = null;
    state.lesson = null;
    state.stage = "path";
    render();
  };
}

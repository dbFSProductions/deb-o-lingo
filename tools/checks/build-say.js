// Build v83: sentences from the cards, and Now say it once a sentence is
// built — ported from Xerra's v167–v176. The pool is read by the app's own
// code (Pilates cards in, Palabras words out, every card's tiles putting its
// own text back together). Then a card's sentence is solved and said into
// the fake microphone: the fake Azure scores it 95, the chips say their
// words (the second tap slow), Yours plays, and nothing is filed. Without a
// key a take is kept to play back and the note says scoring needs the key.
const { open, fakeAzure, tally, STORE } = require("./lib.js");
const { ok, done } = tally("build-say");

const recordingAzure = `(${fakeAzure})();
  window.SpeechSDK.SpeechSynthesizer = function () {
    this.close = () => {};
    const said = (t, bad) => { (window.__sdk.said ||= []).push(String(t)); bad("no synthesis in the checks"); };
    this.speakTextAsync = (t, ok, bad) => said(t, bad);
    this.speakSsmlAsync = (t, ok, bad) => said(t, bad);
  };`;
const MIC = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"];

// Put one card's sentence on screen and build it by tapping its tiles.
async function solveCard(page, id) {
  await page.evaluate(async (id) => {
    const { state } = await import("./js/core.js");
    const { render } = await import("./js/app.js");
    const { library } = await import("./js/store.js");
    const { deckPool, makeDeckSentence } = await import("./js/build.js");
    state.build.items[0] = makeDeckSentence(library.phraseById(id), deckPool());
    Object.assign(state.build, { index: 0, placed: [], tries: 0, solved: false, shown: false, marks: null, hint: null, take: null, sayNote: null });
    render();
  }, id);
  await page.waitForSelector(".build-prompt");
  const answer = await page.evaluate(async () => (await import("./js/core.js")).state.build.items[0].answer);
  for (const text of answer) {
    await page.evaluate((text) => {
      [...document.querySelectorAll('.build-tile[data-where="tray"]')].find((b) => b.textContent === text).click();
    }, text);
  }
  await page.click("#build-check");
  await page.waitForSelector(".build-said");
}

(async () => {
  let { browser, page, errors } = await open({ settings: { azureKey: "k" }, init: recordingAzure, args: MIC });
  const stored = (key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), `${STORE}.${key}`);
  await page.waitForSelector(".tile");

  // The pool, by the app's own code.
  const pool = await page.evaluate(async () => {
    const { deckPool, makeDeckSentence } = await import("./js/build.js");
    const { normaliseSentence } = await import("./js/core.js");
    const pool = deckPool();
    const made = pool.map((p) => makeDeckSentence(p, pool));
    return {
      ids: pool.map((p) => p.id),
      rebuilt: made.filter((m) => normaliseSentence(m.answer.join(" ")) !== normaliseSentence(m.es)).map((m) => m.es),
      clash: made
        .filter((m) => Object.keys(m.decoyOf).some((d) => m.answer.some((a) => normaliseSentence(a) === normaliseSentence(d))))
        .map((m) => m.es),
      punct: made.filter((m) => m.tiles.some((t) => /[¿?¡!.,;:]/.test(t.text))).map((m) => m.es),
      decoys: made.filter((m) => m.tiles.length !== m.answer.length + 3).map((m) => m.es),
      sizes: made.every((m) => m.answer.length >= 3 && m.answer.length <= 7),
      from: made.find((m) => m.phraseId === "pilates-6-1")?.from,
      capital: made.find((m) => m.phraseId === "pilates-6-1")?.answer[0],
    };
  });
  ok(pool.ids.length > 100, `a deep pool of card sentences: ${pool.ids.length}`);
  ok(["pilates-3-1", "pilates-4-2", "pilates-7-5"].every((id) => pool.ids.includes(id)), "Pilates cards are in it, the reformer ones too");
  ok(!pool.ids.some((id) => id.startsWith("palabras-")), "no Palabras word is in it");
  ok(!pool.ids.includes("pilates-3-4"), "a two-word card (No llego) is not");
  ok(pool.rebuilt.length === 0, `every card's tiles put its own text back: ${pool.rebuilt}`);
  ok(pool.clash.length === 0, `no decoy is a word the sentence has, accents aside: ${pool.clash}`);
  ok(pool.punct.length === 0, `no punctuation on the tiles: ${pool.punct}`);
  ok(pool.decoys.length === 0, `three decoys each: ${pool.decoys}`);
  ok(pool.sizes, "three to seven words each");
  ok(pool.from === "El pilates", `a card says its unit: ${pool.from}`);
  ok(pool.capital === "cuántos", `the first word loses its capital: ${pool.capital}`);

  // A round, and a card's sentence solved: Now say it.
  await page.click("[data-open-build]");
  await page.waitForSelector(".build-prompt");
  await solveCard(page, "pilates-6-1");
  ok((await page.textContent(".build-said")) === "¿Cuántos muelles pongo?", "the solved line is the card's own text");
  ok((await page.textContent(".build-from")).includes("From El pilates"), "and says where it is from");
  ok((await page.isVisible("#build-listen")) && (await page.isVisible("#build-record")), "Listen and the mic under it");
  ok(await page.$("#build-yours[disabled]"), "Yours waits for a take");
  ok(/Tap the mic/.test(await page.textContent("#build-say-note")), "the note says what to do");

  // A wrong tile in a card sentence is named as another sentence's.
  const hint = await page.evaluate(async () => {
    const { state } = await import("./js/core.js");
    const { hintFor } = await import("./js/build.js");
    const item = state.build.items[0];
    const stray = Object.keys(item.decoyOf)[0];
    return hintFor(item, [item.answer[0], stray], 1).replace(/<[^>]+>/g, "");
  });
  ok(/ is from another sentence — not this one\.$/.test(hint), `a stray word's hint: ${hint}`);

  // Say it.
  await page.click("#build-record");
  await page.waitForSelector("#build-record.recording");
  ok(await page.$("#build-next[disabled]"), "Next waits while recording");
  await page.waitForTimeout(700);
  ok(/Listening…/.test(await page.textContent("#build-say-note")), "the note counts while listening");
  await page.click("#build-record");
  await page.waitForSelector("#build-say-result .dial-value");
  ok((await page.textContent("#build-say-result .dial-value")).trim() === "95", "the fake score reaches the dial");
  ok((await page.$$("#build-say-result .say-chip")).length === 3, "a chip per word");
  ok(/Every word cleared/.test(await page.textContent(".say-result-text")), "a 95 everywhere has no weakest word");
  ok((await page.$("#build-yours:not([disabled])")) && (await page.$("#build-next:not([disabled])")), "Yours and Next come back");
  ok(/Again\?/.test(await page.textContent("#build-say-note")), "the note offers another go");
  ok((await page.evaluate(() => window.__sdk.files.length)) === 1, "one take went to the scorer");

  // The weakest word, by the drill's rule: one named, a tie of two named
  // together, a tie of more than three not named at all.
  const weakest = await page.evaluate(async () => {
    const { takeResult } = await import("./js/build.js");
    const w = (word, score) => ({ word, score, errorType: "None", phonemes: [] });
    const say = (words) => takeResult({ take: { scored: { words } } }).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    return {
      one: say([w("Empuja", 60), w("el", 90), w("carro", 80)]),
      two: say([w("Empuja", 60), w("el", 60), w("carro", 80)]),
      level: say([w("a", 70), w("b", 70), w("c", 70), w("d", 70)]),
      omitted: say([w("a", 90), { word: "b", errorType: "Omission" }]),
    };
  });
  ok(/Weakest word: «Empuja» at 60/.test(weakest.one), `one weakest word: ${weakest.one}`);
  ok(/Weakest words: «Empuja» and «el» at 60/.test(weakest.two), `a tie of two: ${weakest.two}`);
  ok(/Every word about the same/.test(weakest.level), `four level words name none: ${weakest.level}`);
  ok(/Weakest word: «b» at 0/.test(weakest.omitted), `a missed word scores nothing: ${weakest.omitted}`);

  // A chip says its word; a second tap is the slow one.
  await page.evaluate(() => { window.__sdk.said = []; });
  await page.click('[data-say-chip="muelles"]');
  ok(
    await page.waitForFunction(() => (window.__sdk.said || []).some((t) => /muelles/.test(t))).then(() => true, () => false),
    "the muelles chip says muelles"
  );
  await page.waitForFunction(() => document.querySelector('[data-say-chip="muelles"]').dataset.busy !== "1");
  await page.click('[data-say-chip="muelles"]');
  ok(await page.evaluate(async () => (await import("./js/core.js")).state.build.lastChipSlow === true), "a second tap is slow");

  // Yours plays the take.
  const played = await page.evaluate(async () => {
    const { player } = await import("./js/core.js");
    let got = null;
    const real = player.play.bind(player);
    player.play = (blob, o) => { got = blob?.size ?? 0; return real(blob, o).catch(() => {}); };
    document.getElementById("build-yours").click();
    await new Promise((r) => setTimeout(r, 50));
    return got;
  });
  ok(played > 0, `Yours plays the take: ${played} bytes`);

  // Nothing is filed; Next leaves the take behind.
  const attempts = await stored("attempts");
  ok(!attempts || (Array.isArray(attempts) ? attempts.length === 0 : Object.keys(attempts).length === 0), "no attempt written");
  await page.click("#build-next");
  await page.waitForSelector(".build-tray");
  ok(await page.evaluate(async () => (await import("./js/core.js")).state.build.take === null), "Next leaves the take behind");

  // Home mid-take stops the mic.
  await solveCard(page, "pilates-4-2");
  await page.click("#build-record");
  await page.waitForSelector("#build-record.recording");
  await page.click("[data-go-home]");
  await page.waitForSelector(".tile");
  ok(await page.evaluate(async () => !(await import("./js/core.js")).state.recorder.isRecording), "Home stops the mic");
  ok(errors.length === 0, `no console errors with a key: ${errors.join(" | ")}`);
  await browser.close();

  // Without a key: the take is kept to play back, and nothing is scored.
  ({ browser, page, errors } = await open({ settings: { azureKey: "" }, init: recordingAzure, args: MIC }));
  await page.waitForSelector(".tile");
  await page.click("[data-open-build]");
  await page.waitForSelector(".build-prompt");
  await solveCard(page, "pilates-6-3");
  ok(/needs the Azure key/.test(await page.textContent("#build-say-note")), "without a key the note says scoring needs it");
  await page.click("#build-record");
  await page.waitForSelector("#build-record.recording");
  await page.waitForTimeout(600);
  await page.click("#build-record");
  await page.waitForSelector("#build-yours:not([disabled])");
  ok(/Play Yours/.test(await page.textContent("#build-say-note")), "the take is there to play back");
  ok(!(await page.$("#build-say-result .dial")), "and nothing is scored");
  await done(browser, errors);
})();

// The hand-written course, read as data: what a new batch of cards must not
// break. Ids are referenced by saved attempts, Match refuses two cards with
// the same text in a round, and a Palabras word without its sound, picture
// and focusNote is a card with half its method missing. Then the Words tile
// is opened to see the count it shows matches the course.
const path = require("path");
const { open, tally } = require("./lib.js");
const { ok, done } = tally("content");

(async () => {
  const { COURSE, COURSE_PHRASES, STORIES } = await import(path.resolve(__dirname, "../../docs/js/content.js"));
  const dupes = (list) => list.filter((x, i) => list.indexOf(x) !== i);

  ok(dupes(COURSE_PHRASES.map((p) => p.id)).length === 0, `phrase ids unique: ${dupes(COURSE_PHRASES.map((p) => p.id))}`);
  ok(dupes(COURSE_PHRASES.map((p) => p.text)).length === 0, `phrase texts unique: ${dupes(COURSE_PHRASES.map((p) => p.text))}`);
  const lessonIds = COURSE.flatMap((u) => u.lessons.map((l) => l.id));
  ok(dupes(lessonIds).length === 0, `lesson ids unique: ${dupes(lessonIds)}`);
  ok(dupes(STORIES.map((s) => s.id)).length === 0, "story ids unique");
  const missing = COURSE_PHRASES.filter((p) => !p.text || !p.translation || !p.focusNote);
  ok(missing.length === 0, `every card has text, translation, focusNote: ${missing.map((p) => p.id)}`);

  const palabras = COURSE.find((u) => u.id === "palabras");
  const words = palabras.lessons.flatMap((l) => l.phrases);
  const bare = words.filter((p) => !p.sounds || !p.picture);
  ok(bare.length === 0, `every Palabras word has sounds and picture: ${bare.map((p) => p.id)}`);
  const sentence = words.filter((p) => /[.!]$/.test(p.text));
  ok(sentence.length === 0, `no Palabras word ends in a stop: ${sentence.map((p) => p.id)}`);

  // A story's length is the promise its tier's banner makes, and every
  // answer must point at one of its options.
  const { STORY_TIERS, tierOf } = await import(path.resolve(__dirname, "../../docs/js/content.js"));
  const badAnswer = STORIES.filter((s) => s.questions.some((q) => !(q.answer >= 0 && q.answer < q.options.length)));
  ok(badAnswer.length === 0, `every answer is one of its options: ${badAnswer.map((s) => s.id)}`);
  const shortTier = STORIES.filter((s) => tierOf(s) === "easy");
  const longShort = shortTier.filter((s) => s.lines.length !== 4 || s.questions.length !== 3);
  ok(longShort.length === 0, `every Short story is four lines and three questions: ${longShort.map((s) => s.id)}`);
  // v82: every tier keeps its banner's promise, not only Short — the new
  // Longer and Longer still ones are the ones she asked for.
  const SHAPE = { easy: [4, 3], harder: [5, 4], longer: [6, 4], long: [7, 5], hard: [8, 5] };
  const offShape = STORIES.filter((s) => { const [l, q] = SHAPE[tierOf(s)]; return s.lines.length !== l || s.questions.length !== q; });
  ok(offShape.length === 0, `every story is its tier's length: ${offShape.map((s) => s.id)}`);
  const count = (t) => STORIES.filter((s) => tierOf(s) === t).length;
  ok(count("longer") === 11 && count("long") === 10 && count("hard") === 3, `Longer 11, Longer still 10, Hard 3: ${count("longer")}, ${count("long")}, ${count("hard")}`);
  ok(STORY_TIERS.every((t) => STORIES.some((s) => tierOf(s) === t.id)), "every tier has a story");

  // Pilates (v74): the instructor's unit is on the course just before El
  // pasado, and its body words are four Palabras lessons.
  const pilates = COURSE.find((u) => u.id === "pilates");
  ok(pilates?.lessons.length === 7 && pilates.lessons.every((l) => l.phrases.length === 5), "El pilates: seven lessons of five");
  // v82: the reformer, the chair and the springboard, appended after the mat.
  ok(pilates.lessons.map((l) => l.id).join() === "pilates-1,pilates-2,pilates-3,pilates-4,pilates-5,pilates-6,pilates-7", "El pilates lessons in order, the reformer ones appended");
  const reformer = pilates.lessons.slice(3).flatMap((l) => l.phrases.map((p) => p.text)).join(" ");
  ok(["muelles", "carro", "barra", "correas", "silla", "springboard"].every((w) => reformer.includes(w)), "the new lessons name the springs, carriage, bar, straps, chair and springboard");
  ok(COURSE.findIndex((u) => u.id === "pilates") === COURSE.findIndex((u) => u.id === "pasado") - 1, "El pilates sits just before El pasado");
  const newWords = palabras.lessons.filter((l) => ["palabras-21", "palabras-22", "palabras-23", "palabras-24"].includes(l.id));
  ok(newWords.length === 4 && newWords.every((l) => l.phrases.length === 5), "four new Palabras lessons of five");

  const { browser, page, errors } = await open();
  await page.waitForSelector(".tile");
  const tile = await page.textContent('[data-section="words"]');
  ok(tile.includes(`${words.length} words`), `Words tile says ${words.length} words: ${tile.trim()}`);

  await page.click('[data-section="practice"]');
  await page.waitForFunction(() => document.querySelector("#view").textContent.includes("El pasado"));
  ok((await page.textContent("#view")).includes("El pilates"), "El pilates is on the Practice path");

  // The Stories list: every story a row, the Short banner counting the new ones.
  await page.evaluate(async () => {
    const { state } = await import("./js/core.js");
    const { render } = await import("./js/app.js");
    Object.assign(state, { tab: "learn", stage: "path", section: null });
    render();
  });
  await page.waitForSelector("[data-open-stories]");
  await page.click("[data-open-stories]");
  await page.waitForSelector(".story-row");
  ok((await page.$$(".story-row")).length === STORIES.length, `${STORIES.length} story rows`);
  const banner = await page.$eval(".list-banner", (el) => el.textContent.replace(/\s+/g, " ").trim());
  ok(banner.startsWith("Short") && banner.endsWith(`0 of ${shortTier.length}`), `the Short banner reads 0 of ${shortTier.length}: ${banner}`);
  const banners = await page.$$eval(".list-banner", (els) => els.map((el) => el.textContent.replace(/\s+/g, " ").trim()));
  ok(banners.some((t) => t.startsWith("Longer still") && t.endsWith("of 10")), `the Longer still banner counts ten: ${banners}`);
  await page.click('[data-open-story="historia-35"]');
  await page.waitForSelector(".story-q");
  ok((await page.$$(".story-line")).length === 4 && (await page.$$(".story-q")).length === 3, "historia-35 opens on four lines and three questions");
  // A new Longer still one opens at its length.
  await page.click("[data-open-stories]");
  await page.waitForSelector('[data-open-story="historia-52"]');
  await page.click('[data-open-story="historia-52"]');
  await page.waitForSelector(".story-q");
  ok((await page.$$(".story-line")).length === 7 && (await page.$$(".story-q")).length === 5, "historia-52 opens on seven lines and five questions");
  ok((await page.textContent("#view")).includes("Longer still"), "historia-52 says its tier");
  await done(browser, errors);
})();

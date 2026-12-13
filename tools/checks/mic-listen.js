// Nothing plays the model into an open mic (Codex, on #76). The recorder
// runs with echo cancellation off, so a model played on the speaker while
// recording would be in her take and in its score. In Build, Listen is
// greyed and refuses while the mic is open; in the drill, Listen and Slow
// do the same and come back once the take is in. Every play is spied on —
// the player and the browser voice — and Listen is pressed for real (a
// disabled button is clicked through `el.click()`, which a person cannot
// do, to show the handler refuses too).
const { open, stubWorker, fakeAzure, tally } = require("./lib.js");
const { ok, done } = tally("mic-listen");

const spy = "window.__plays = 0;";

(async () => {
  const { browser, page, errors } = await open({
    settings: { azureKey: "k" },
    init: `${spy}(${fakeAzure})();`,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  await stubWorker(page);
  await page.waitForSelector(".tile");
  // Count every play, whichever way it goes out.
  await page.evaluate(async () => {
    const { player } = await import("/js/core.js");
    const { browserSpeech, speech } = await import("/js/speech.js");
    const realPlay = player.play.bind(player);
    player.play = (...a) => { window.__plays++; return realPlay(...a).catch(() => {}); };
    browserSpeech.speak = () => { window.__plays++; };
    const realModel = speech.modelAudio.bind(speech);
    speech.modelAudio = (...a) => { window.__plays++; return realModel(...a); };
  });
  const plays = () => page.evaluate(() => window.__plays);
  // A fake 95 (or a first sentence built) wins medals: one overlay each.
  const clearPrizes = async () => {
    await page.waitForTimeout(300);
    while (await page.$("#prize-continue")) { await page.click("#prize-continue"); await page.waitForTimeout(150); }
  };
  const recording = () => page.waitForFunction(async () => (await import("/js/core.js")).state.recorder.isRecording);

  // --- Build.
  await page.click("[data-open-build]");
  await page.waitForSelector(".build-prompt");
  const answer = await page.evaluate(async () => (await import("/js/core.js")).state.build.items[0].answer);
  for (const text of answer) {
    await page.evaluate((text) => {
      [...document.querySelectorAll('.build-tile[data-where="tray"]')].find((b) => b.textContent === text).click();
    }, text);
  }
  await page.click("#build-check");
  await page.waitForSelector(".build-said");
  await clearPrizes();
  await page.waitForTimeout(300);
  await page.click("#build-record");
  await recording();
  await page.waitForSelector("#build-record.recording");
  ok(await page.$("#build-listen[disabled]"), "Build: Listen is greyed while recording");
  let before = await plays();
  await page.evaluate(() => document.getElementById("build-listen").click());
  await page.waitForTimeout(200);
  ok((await plays()) === before, "Build: and pressing it plays nothing");
  await page.waitForTimeout(500);
  await page.click("#build-record");
  await page.waitForSelector("#build-listen:not([disabled])");
  await clearPrizes();
  before = await plays();
  await page.click("#build-listen");
  await page.waitForTimeout(200);
  ok((await plays()) > before, "Build: once the take is in, Listen plays again");

  // --- The drill.
  await page.evaluate(async () => {
    const { library } = await import("/js/store.js");
    const a = library.addPhrase({ text: "Buenos días a todos", translation: "Good morning all" });
    (await import("/js/core.js")).state.tab = "learn";
    (await import("/js/drill.js")).startPractice([a]);
  });
  await page.waitForSelector("#record");
  await page.waitForTimeout(800);
  await page.click("#record");
  await recording();
  await page.waitForSelector("#record.recording");
  ok((await page.$("#listen[disabled]")) && (await page.$("#slow[disabled]")), "drill: Listen and Slow are greyed while recording");
  // A model clip to play, so a refusal is a refusal and not "nothing loaded".
  await page.evaluate(async () => {
    (await import("/js/core.js")).state.modelBlob = new Blob([new Uint8Array(64)], { type: "audio/wav" });
  });
  before = await plays();
  await page.evaluate(() => { document.getElementById("listen").click(); document.getElementById("slow").click(); });
  await page.waitForTimeout(200);
  ok((await plays()) === before, "drill: and pressing them plays nothing");
  await page.waitForTimeout(500);
  await page.click("#record");
  await page.waitForSelector("#listen:not([disabled])");
  await clearPrizes();
  ok(await page.$("#slow:not([disabled])"), "drill: both come back once the take is in");

  // A take too short to keep hands them back too.
  await page.click("#record");
  await recording();
  await page.evaluate(async () => {
    const { state } = await import("/js/core.js");
    state.recorder.stop = async () => null;
  });
  await page.click("#record");
  await page.waitForFunction(() => /Too short/.test(document.getElementById("record-label")?.textContent ?? ""));
  ok((await page.$("#listen:not([disabled])")) && (await page.$("#slow:not([disabled])")), "drill: a too-short take hands them back");
  await page.evaluate(async () => (await import("/js/core.js")).stopEverything());
  await done(browser, errors);
})();

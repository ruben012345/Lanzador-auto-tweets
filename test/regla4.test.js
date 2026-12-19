// Rule 4 of the StayLiquid office (AGENTS.md, after office PR #67): the code makes every trades tweet follow it.
// A trades tweet may show a single real trade, even only the winners, if it links the full public history with
// wins and losses, gives the figure with its source and says gross or net, projects nothing and carries the risk
// notice of its approved template. And nothing says «no custody» or «we don't hold your keys».
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  summarizeCloses, terminalTweet, tradeTweet, tradeFacts, pickTradeCloses, statsFromFacts,
  RISK_NOTICE, HISTORY_LINE, TRADE_TWEET_MODES
} from "../src/plantillas.js";
import { brakeProblems, tradeTweetProblems } from "../src/frenos.js";

const H = 3600000;
const NOW = Date.parse("2026-12-19T12:00:00Z");
const HISTORY = "https://stayliquid.tech/copy-trading";
const close = (sig, pct, cost, hoursAgo) => ({
  mint: `M-${sig}`, sig, cost, proceeds: cost * (1 + pct / 100), profit: cost * pct / 100, pct,
  openAt: NOW - (hoursAgo + 1) * H, closeAt: NOW - hoursAgo * H
});
const full = text => `${text}\n${HISTORY}`;
// X counts a link as 23 characters.
const xLength = text => [...text.replace(/https?:\/\/\S+/g, "x".repeat(23))].length;

const WIN = close("5xYzAbCdEf", 80, 0.5, 1);
const LOSS = close("9LoSsSiG", -30, 1, 2);

// --- the projection brake (every StayLiquid text) ---

for (const text of [
  "The wallet did +40% a month in November",
  "That is 12 SOL per month on autopilot",
  "+120% al año con StayLiquid",
  "Son 5 SOL al mes sin hacer nada",
  "You too can catch the next 10x",
  "You could make this every week",
  "Tú también puedes ganar así",
  "Imagine doing this every day"
]) {
  test(`a projection is braked: «${text}»`, () => {
    assert.match(brakeProblems(text).join(" | "), /proyecta/);
  });
}

for (const text of [
  "Bitcoin hit its highest level in a month",
  "Solana memecoins are up 5% this week",
  "A year ago this token did not exist",
  "Memecoin volume doubled in a day on Solana"
]) {
  test(`market news is not a projection: «${text}»`, () => {
    assert.deepEqual(brakeProblems(text), []);
  });
}

// --- custody (rule 3): never «no custody» nor «we don't hold your keys» ---

for (const text of [
  "We never hold your keys",
  "StayLiquid doesn't store your private keys",
  "No guardamos tus claves",
  "El Autopilot funciona sin custodia",
  "Autopilot: self-custodial copy trading"
]) {
  test(`a custody claim is braked: «${text}»`, () => {
    assert.match(brakeProblems(text).join(" | "), /custodi/);
  });
}

// --- the trades tweet modes ---

test("the trades tweet modes are off, summary, each and wins", () => {
  assert.deepEqual(TRADE_TWEET_MODES, ["off", "summary", "each", "wins"]);
});

test("«wins» picks only the trades in profit, «each» picks wins and losses, both leave out the small ones", () => {
  const dust = close("dust", 400, 0.05, 1);
  const flat = close("flat", 0, 1, 3);
  const old = close("old", 50, 1, 30);
  const all = [WIN, LOSS, dust, flat, old];
  const wins = pickTradeCloses(all, { now: NOW, windowHours: 24, minSol: 0.2, winsOnly: true });
  assert.deepEqual(wins.map(c => c.sig), ["5xYzAbCdEf"]);
  const each = pickTradeCloses(all, { now: NOW, windowHours: 24, minSol: 0.2, winsOnly: false });
  assert.deepEqual(each.map(c => c.sig).sort(), ["5xYzAbCdEf", "9LoSsSiG", "flat"].sort());
});

// --- the single trade template ---

for (const language of ["en", "es"]) {
  for (const [name, c] of [["win", WIN], ["loss", LOSS]]) {
    test(`the single trade tweet (${language}, ${name}) follows rule 4 and fits in a tweet`, () => {
      const text = full(tradeTweet(c, { language }));
      assert.deepEqual(brakeProblems(text), [], "the template breaks the brakes");
      assert.deepEqual(tradeTweetProblems(text, { historyUrl: HISTORY }), []);
      assert.ok(xLength(text) <= 280, `${xLength(text)} characters`);
      assert.ok(text.includes(RISK_NOTICE[language]), "no risk notice");
      assert.ok(text.includes(HISTORY_LINE[language]), "no full history line");
      assert.match(text, language === "es" ? /bruto/ : /gross/);
      assert.match(text, /5xYzAb|9LoSsS/, "no transaction to check it against");
      assert.match(text, c.pct > 0 ? /\+80[.,]0 ?%/ : /-30[.,]0 ?%/);
    });
  }
}

test("the trades templates do not call the followed wallet «the StayLiquid bot» (the web says it is a wallet StayLiquid follows)", () => {
  const s = summarizeCloses([WIN, LOSS], { now: NOW, windowHours: 24, minSol: 0.2 });
  for (const language of ["en", "es"]) {
    for (const text of [tradeTweet(WIN, { language }), terminalTweet(s, { language })]) {
      assert.doesNotMatch(text, /\bbot\b/i, text);
      assert.match(text, language === "es" ? /wallet que sigue StayLiquid/i : /wallet StayLiquid follows/i, text);
    }
  }
});

test("a single trade keeps its figures in the facts, so Rewrite can redo it in the other language", () => {
  const stats = statsFromFacts(tradeFacts(WIN).join("\n"));
  assert.equal(stats.kind, "trade");
  assert.equal(stats.sig, WIN.sig);
  assert.equal(full(tradeTweet(stats, { language: "es" })).includes("+80,0 %"), true);
});

// --- the summary template (terminal) gets the same notice and history line ---

test("the 24 h summary follows rule 4 too and fits in a tweet in the longest case", () => {
  const many = Array.from({ length: 12 }, (_, i) => close(`s${i}`, i % 3 === 0 ? -55.55 : i % 3 === 1 ? 123.45 : 0, 1.234, i + 1));
  const s = summarizeCloses(many, { now: NOW, windowHours: 24, minSol: 0.2 });
  for (const language of ["en", "es"]) {
    const text = full(terminalTweet(s, { language }));
    assert.deepEqual(brakeProblems(text), []);
    assert.deepEqual(tradeTweetProblems(text, { historyUrl: HISTORY }), []);
    assert.ok(xLength(text) <= 280, `${language}: ${xLength(text)} characters`);
  }
});

// --- the rule 4 check of a trades tweet ---

test("a trades tweet without the risk notice, the full history link or gross/net is stopped, each with its reason", () => {
  const good = full(tradeTweet(WIN, { language: "en" }));
  assert.match(tradeTweetProblems(good.replace(RISK_NOTICE.en, ""), { historyUrl: HISTORY }).join(" | "), /aviso de riesgo/);
  assert.match(tradeTweetProblems(good.replace(HISTORY, "https://stayliquid.tech"), { historyUrl: HISTORY }).join(" | "), /historial completo/);
  assert.match(tradeTweetProblems(good.replace(/gross[^)]*/, "before fees"), { historyUrl: HISTORY }).join(" | "), /bruta o neta/);
});

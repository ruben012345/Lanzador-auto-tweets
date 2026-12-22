// What a trades tweet and a promo tweet say has to match what the web publishes. Checked against the live
// /api/copy/history and the pages of stayliquid.tech on 2026-12-22:
//   · `sig` is the web's own id ("b" + 24 hex digits), not a Solana signature, so nothing may call it «tx»;
//   · the history lists about the last 300 trades and gives older ones only as totals, so it is not «full»;
//   · the trades are those of a third-party wallet StayLiquid follows, «not a StayLiquid strategy»;
//   · a position bought before that list starts has no known cost in it, so it has no known profit either.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import {
  summarizeCloses, terminalTweet, terminalFacts, tradeTweet, tradeFacts, pickTradeCloses, promoFacts,
  PROMO_ANGLES, SL_PROMPT_RULES, HISTORY_LINE
} from "../src/plantillas.js";
import { brakeProblems, tradeTweetProblems } from "../src/frenos.js";

register("./helpers/loader.mjs", import.meta.url);
const { computeCloses } = await import("../src/index.js");
const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

const H = 3600000;
const NOW = Date.parse("2026-12-22T21:00:00Z");
const HISTORY = "https://stayliquid.tech/copy-trading";
const xLength = text => [...text.replace(/https?:\/\/\S+/g, "x".repeat(23))].length;
const full = text => `${text}\n${HISTORY}`;
const op = (mint, side, sol, tokens, hoursAgo, extra = {}) => ({
  mint, side, sol, tokens, at: NOW - hoursAgo * H, sig: `b${mint}${side}${hoursAgo}`, sellFrac: side === "sell" ? 1 : null, ...extra
});

// --- the panel ---

test("every id of the panel is used once", () => {
  const ids = [...read("../src/app.html").matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.ok(ids.length > 50, "the ids were not read");
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test("the panel opens and closes the same number of divs", () => {
  const html = read("../src/app.html").replace(/<script[\s\S]*?<\/script>/g, "");
  assert.equal((html.match(/<\/div>/g) || []).length, (html.match(/<div\b/g) || []).length);
});

// --- a close whose cost is not in the list ---

test("a close with part of its buys before the list has no known profit (real case of 22-dic: it read +374 %)", () => {
  const [c] = computeCloses([op("PART", "buy", 0.884, 4128024, 3), op("PART", "sell", 4.192, 16743000, 2)]);
  assert.equal(c.profit, null);
  assert.equal(c.pct, null);
  assert.deepEqual(pickTradeCloses([c], { now: NOW, windowHours: 24, minSol: 0.2 }), [], "it would get its own tweet");
});

test("a close with no buy in the list is kept as unknown, not lost in silence", () => {
  const closes = computeCloses([op("NONE", "sell", 1.124, 20460000, 2)]);
  assert.equal(closes.length, 1);
  assert.equal(closes[0].profit, null);
});

test("rounded amounts and a few leftover tokens do not hide a close that is known", () => {
  const [c] = computeCloses([op("OK", "buy", 1.377, 34103390, 3), op("OK", "sell", 1.174, 34230000, 2)]);
  assert.ok(Math.abs(c.profit - (1.174 - 1.377)) < 1e-9);
});

// The two closes of the live history where the list lacks a sale: they read -49.9 % and -41.3 %, and the web said +17.3 % and +9.9 %.
for (const [share, bought, sold] of [["43 %", 1000000, 427430], ["53 %", 1000000, 533840], ["98 %", 1000000, 980000]]) {
  test(`a close that sold ${share} of what the list says was bought has a sale missing, so its profit is unknown`, () => {
    const [c] = computeCloses([op("GAP", "buy", 1, bought, 3), op("GAP", "sell", 0.5, sold, 2)]);
    assert.equal(c.profit, null);
    assert.equal(c.pct, null);
    assert.deepEqual(pickTradeCloses([c], { now: NOW, windowHours: 24, minSol: 0.2 }), [], "it would get its own tweet");
    const s = summarizeCloses([c], { now: NOW, windowHours: 24, minSol: 0.2 });
    assert.ok(!s || s.n === 0, "it would count as a loss in the summary");
  });
}

test("a few tokens left in the wallet do not hide a close that is known (the widest real gap is 0.05 %)", () => {
  for (const sold of [999540, 995000]) {
    const [c] = computeCloses([op("DUST", "buy", 1, 1000000, 3), op("DUST", "sell", 1.2, sold, 2)]);
    assert.ok(Math.abs(c.profit - 0.2) < 1e-9, String(sold));
  }
});

test("a close without token amounts cannot be checked, so its profit is unknown", () => {
  const [c] = computeCloses([op("NOQTY", "buy", 1, null, 3), op("NOQTY", "sell", 2, null, 2)]);
  assert.equal(c.profit, null);
});

test("partial sales add up: bought once, sold in two halves", () => {
  const [c] = computeCloses([
    op("HALF", "buy", 1, 1000, 4), op("HALF", "sell", 0.7, 500, 3, { sellFrac: 0.5 }), op("HALF", "sell", 0.8, 500, 2)
  ]);
  assert.ok(Math.abs(c.profit - 0.5) < 1e-9);
});

test("a buy and its sale in the same second are one closed trade (the web lists the newest first, the sale before)", () => {
  const closes = computeCloses([op("FAST", "sell", 0.9, 1000, 2), op("FAST", "buy", 1, 1000, 2)]);
  assert.equal(closes.length, 1);
  assert.ok(Math.abs(closes[0].profit + 0.1) < 1e-9);
});

test("the summary leaves an unknown close out of the figures and says so, in the tweet and in the facts", () => {
  const closes = computeCloses([
    op("A", "buy", 1, 1000, 5), op("A", "sell", 1.2, 1000, 4),
    op("PART", "buy", 0.884, 4128024, 3), op("PART", "sell", 4.192, 16743000, 2)
  ]);
  const s = summarizeCloses(closes, { now: NOW, windowHours: 24, minSol: 0.2 });
  assert.equal(s.n, 1);
  assert.equal(s.unknown, 1);
  assert.ok(Math.abs(s.sumSol - 0.2) < 1e-9);
  assert.match(terminalTweet(s, { language: "en" }), /1 more, result unknown/);
  assert.match(terminalTweet(s, { language: "es" }), /1 más sin cifra conocida/);
  assert.match(terminalFacts(s).join("\n"), /1 closed trade\(s\) left out: the page does not list all their buys and sales/);
  assert.doesNotMatch(terminalFacts(s).join("\n"), /every closed trade counted/);
});

test("with every cost known the tweet does not mention unknown ones", () => {
  const s = summarizeCloses(computeCloses([op("A", "buy", 1, 1000, 5), op("A", "sell", 1.2, 1000, 4)]), { now: NOW, windowHours: 24, minSol: 0.2 });
  assert.doesNotMatch(terminalTweet(s, { language: "en" }), /unknown/);
  assert.match(terminalFacts(s).join("\n"), /every closed trade counted/);
});

test("the longest real summary fits with the unknown ones, and never drops them", () => {
  // The list holds about 300 trades of around 0.5 SOL: this is already more than it can show.
  const big = { n: 150, wins: 75, losses: 75, flat: 0, unknown: 99, sumSol: -123.456, bestPct: 4999.9, worstPct: -100, lastSig: "z", windowHours: 168, until: NOW };
  for (const language of ["en", "es"]) {
    const text = full(terminalTweet(big, { language }));
    assert.ok(xLength(text) <= 280, `${language}: ${xLength(text)} characters`);
    assert.match(text, language === "es" ? /99 más sin cifra conocida/ : /99 more, result unknown/);
    assert.deepEqual(tradeTweetProblems(text, { historyUrl: HISTORY }), []);
    assert.deepEqual(brakeProblems(text), []);
  }
});

test("a single trade fits too, with other closes of unknown cost next to it", () => {
  const one = { n: 1, wins: 1, losses: 0, flat: 0, unknown: 99, sumSol: 123.456, bestPct: 4999.9, worstPct: 4999.9, lastSig: "z", lastPct: 4999.9, lastSol: 123.456, windowHours: 168, until: NOW };
  for (const language of ["en", "es"]) {
    const text = full(terminalTweet(one, { language }));
    assert.ok(xLength(text) <= 280, `${language}: ${xLength(text)} characters`);
    assert.match(text, language === "es" ? /99 más sin cifra conocida/ : /99 more, result unknown/);
    assert.match(text, language === "es" ? /bruto/ : /gross/);
  }
});

// --- the words ---

const CLOSE = { mint: "M", sig: "b9dcaa6ca9feb9963bd41096f", cost: 0.5, proceeds: 0.9, profit: 0.4, pct: 80, openAt: NOW - 2 * H, closeAt: NOW - H };
const SUMMARY = summarizeCloses([CLOSE, { ...CLOSE, sig: "b2", profit: -0.1, pct: -20 }], { now: NOW, windowHours: 24, minSol: 0.2 });

for (const language of ["en", "es"]) {
  for (const [name, text] of [["single", tradeTweet(CLOSE, { language })], ["summary", terminalTweet(SUMMARY, { language })]]) {
    test(`the ${name} trades tweet (${language}) shows no «tx», does not call the history full and says whose trades they are`, () => {
      assert.doesNotMatch(text, /\btx\b|b9dcaa/i, "the web's own id is not a transaction");
      assert.doesNotMatch(text, /\bfull\b|completo/i, "the list is not the full history");
      assert.match(text, language === "es" ? /wallet que seguimos, no es estrategia nuestra/i : /wallet we follow, not our strategy/i);
    });
  }
}

test("the history line names the source and says it has wins and losses", () => {
  assert.match(HISTORY_LINE.en, /source.*wins and losses/i);
  assert.match(HISTORY_LINE.es, /fuente.*ganancias y pérdidas/i);
});

test("the facts of a trade say the id is the web's own, not a transaction", () => {
  const facts = tradeFacts(CLOSE).slice(0, 3).join("\n");
  assert.doesNotMatch(facts, /\btx\b/);
  assert.match(facts, /not a Solana transaction/);
});

test("the promo never says the trades are StayLiquid's or its bot's, nor that every trade is public", () => {
  const prompt = read("../src/index.js").split("\n").find(l => l.includes("Write ONE promotional tweet for StayLiquid"));
  assert.ok(prompt, "the promo prompt was not found");
  const all = [prompt, ...PROMO_ANGLES, ...promoFacts({ angle: "", recent: [] })].join("\n");
  assert.doesNotMatch(all, /\bbot\b|fully public|every trade|its record/i);
  assert.match(all, /wallet that StayLiquid follows/);
  assert.match(all, /not a StayLiquid strategy/);
  assert.match(SL_PROMPT_RULES.join("\n"), /never call them ours/i);
});

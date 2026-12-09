// The brakes every StayLiquid tweet goes through before it is queued or published.
import { test } from "node:test";
import assert from "node:assert/strict";
import { brakeProblems, stripBareDomains, hasLink } from "../src/frenos.js";

const blocked = [
  ["Copy the bot live on StayLiquid", /copy the bot/],
  ["Want in? copy the StayLiquid bot today", /copy the bot/],
  ["Copying the bot is easy", /copy the bot/],
  ["Copia el bot en StayLiquid", /copy the bot/],
  ["+42% in 3 hours. Copy it live on StayLiquid", /copy the bot/],
  ["Copy every trade with your own limits", /copy the bot/],
  ["Copy its trades in one click", /copy the bot/],
  ["Cópialo en directo en StayLiquid", /copy the bot/],
  ["Non-custodial: StayLiquid never holds your funds.", /never holds your funds/],
  ["StayLiquid never holds user funds", /never holds your funds/],
  ["StayLiquid nunca custodia tus fondos", /never holds your funds/],
  ["Guaranteed profits every week", /promesa/],
  ["Risk-free memecoin trading", /promesa/],
  ["Trade with zero risk", /promesa/],
  ["Opera sin riesgo", /promesa/],
  ["Easy money on Solana", /promesa/],
  ["Ganancias garantizadas", /promesa/],
  ["Check pump.fun for the chart", /dominio suelto/],
  ["More on stayliquid.tech", /dominio suelto/]
];

for (const [text, why] of blocked) {
  test(`blocks: ${text}`, () => {
    const problems = brakeProblems(text);
    assert.ok(problems.some(p => why.test(p)), `expected ${why} in ${JSON.stringify(problems)}`);
  });
}

const allowed = [
  "StayLiquid live terminal, last 24h: 5 trades closed, 3 in profit, 2 at a loss. Not investment advice.\nhttps://stayliquid.tech",
  "In the manual copy, each order is signed by the user in their own wallet.",
  "Bitcoin ETF flows turn positive as SOL reclaims $200.",
  "Past results don't predict future ones.",
  "Memecoins are volatile: you can lose what you put in."
];

for (const text of allowed) {
  test(`lets through: ${text.slice(0, 50)}`, () => {
    assert.deepEqual(brakeProblems(text), []);
  });
}

test("a full https link to the app is not a bare domain", () => {
  assert.deepEqual(brakeProblems("Watch it live\nhttps://stayliquid.tech"), []);
});

test("stripBareDomains still turns pump.fun into Pump fun and keeps real links", () => {
  assert.equal(stripBareDomains("New launch on pump.fun https://stayliquid.tech"), "New launch on Pump fun https://stayliquid.tech");
});

test("hasLink sees full links and bare domains", () => {
  assert.equal(hasLink("see https://stayliquid.tech"), true);
  assert.equal(hasLink("see x.com"), true);
  assert.equal(hasLink("no link here"), false);
});

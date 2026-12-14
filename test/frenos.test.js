// The brakes every StayLiquid tweet goes through before it is queued or published.
import { test } from "node:test";
import assert from "node:assert/strict";
import { brakeProblems, stripBareDomains, hasLink, BrakeError } from "../src/frenos.js";

test("a text that breaks the brakes carries the text, the reasons and the note for Errores", () => {
  const error = new BrakeError("Copy the bot now", ["invita a copiar el bot («copy the bot»)"]);
  assert.ok(error instanceof Error);
  assert.equal(error.text, "Copy the bot now");
  assert.deepEqual(error.problems, ["invita a copiar el bot («copy the bot»)"]);
  assert.equal(error.message, "el texto rompe los frenos (invita a copiar el bot («copy the bot»))");
  assert.match(error.note, /^No se publica: invita a copiar el bot.*Edítalo o bórralo\.$/);
});

const blocked = [
  ["Copy the bot live on StayLiquid", /copy the bot/],
  ["Want in? copy the StayLiquid bot today", /copy the bot/],
  ["Copying the bot is easy", /copy the bot/],
  ["Copia el bot en StayLiquid", /copy the bot/],
  ["+42% in 3 hours. Copy it live on StayLiquid", /copy the bot/],
  ["Copy every trade with your own limits", /copy the bot/],
  ["Copy its trades in one click", /copy the bot/],
  ["Cópialo en directo en StayLiquid", /copy the bot/],
  ["Copy trade with StayLiquid today", /copy the bot/],
  ["copy our trades live", /copy the bot/],
  ["copy-trade the bot", /copy the bot/],
  ["Mirror the bot's trades", /copy the bot/],
  ["Copia nuestras operaciones", /copy the bot/],
  ["Auto Copy is live", /Auto Copy/],
  ["Non-custodial by design", /custodia/],
  ["We don't hold your funds", /never holds your funds/],
  ["StayLiquid does not touch your money", /never holds your funds/],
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

// Rule 4: no gain testimonials and no profit figures tied to trades, users, the bot or a call.
const gains = [
  "+250 % on our call",
  "We made $3k this morning",
  "10x from the signal",
  "Check the bot's PnL on the terminal",
  "The ROI speaks for itself",
  "A profit of 4 SOL before lunch",
  "The bot is up 300% this week",
  "Our call did 5x in one hour",
  "He turned $500 into $20k on Solana",
  "Another +40% trade for the bot",
  "Users are up 40% since Monday",
  "A trader made $1.2M on this memecoin",
  "Banked 12 SOL with StayLiquid",
  "180% profit before breakfast",
  "Profits: +3.2 SOL today",
  "+80% con nuestra señal",
  "Un usuario ganó 3.000 $ en una hora",
  "Ganancia de 3 SOL con el bot",
  "+42% in 3 hours on our call",
  "5x in a day with the bot",
  "+250% gains for our followers",
  "Best trade of the week: +80%",
  "Our call: 10x",
  "Our members are banking 3x",
  "A 92% win rate and counting",
  "El bot ganó un 12 % hoy",
  "Ganamos un 40 % esta mañana",
  "La señal subió un 80%"
];
for (const text of gains) {
  test(`blocks a gain figure: ${text}`, () => {
    const problems = brakeProblems(text);
    assert.ok(problems.some(p => /ganancias/.test(p)), `expected a gain problem in ${JSON.stringify(problems)}`);
  });
}

// Neutral market data about a token is news, not a testimonial.
const market = [
  "BONK is up 12% in 24h as volume jumps to $45M.",
  "PEPE market cap tops $3B, trading volume up 40% in 24h.",
  "SOL trades at $212, down 3.5% on the day.",
  "WIF jumps 30% while Solana memecoin volume hits $1.2B.",
  "Fartcoin climbs 15% in 24h and traders watch the $1 level.",
  "A new memecoin makes a $10M market cap debut in one hour.",
  "A Dogecoin ETF filing sends DOGE up 8% on heavy trade volume.",
  "Solana memecoin traders: BONK is up 12% in 24h.",
  "Solana gana un 5 % en 24 h y su precio llega a 212 $.",
  "The bot trades live 24/7: every trade, fully public.",
  "A whale's 5,000 SOL trade shakes the BONK order book.",
  "One $2M trade moved the price of PEPE today.",
  "A holder made a $2M buy of WIF this morning.",
  "Bullish signal: SOL holds above $200 this week.",
  "BONK posts 25% gains in a week.",
  "El bot opera en directo: cada operación, a la vista de todos."
];
for (const text of market) {
  test(`lets market data through: ${text.slice(0, 50)}`, () => {
    assert.deepEqual(brakeProblems(text), []);
  });
}

const allowed = [
  "StayLiquid live terminal, last 24h: 5 trades closed, 3 in profit, 2 at a loss. Not investment advice.\nhttps://stayliquid.tech",
  "In the manual copy, each order is signed by the user in their own wallet.",
  "Bitcoin ETF flows turn positive as SOL reclaims $200.",
  "Past results don't predict future ones.",
  "Memecoins are volatile: you can lose what you put in.",
  "There is no risk of delisting, the exchange says.",
  "Deposits guaranteed by the FDIC stay safe, regulators say.",
  "Follow the bot live on the terminal"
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

test("a missing space after a full stop is not a domain: «profit.Sol» keeps the word", () => {
  assert.equal(stripBareDomains("Took profit.Sol is up 4% today"), "Took profit. Sol is up 4% today");
  assert.equal(stripBareDomains("Big move.SOL leads the day"), "Big move. SOL leads the day");
  assert.deepEqual(brakeProblems(stripBareDomains("Took profit.Sol is up 4% today")), []);
});

test("a lowercase bare domain is still removed, and Pump.Fun is still Pump fun", () => {
  assert.equal(stripBareDomains("Trending on dexscreener.com now"), "Trending on Dexscreener now");
  assert.equal(stripBareDomains("New launch on Pump.Fun today"), "New launch on Pump fun today");
});

test("hasLink sees full links and bare domains", () => {
  assert.equal(hasLink("see https://stayliquid.tech"), true);
  assert.equal(hasLink("see x.com"), true);
  assert.equal(hasLink("no link here"), false);
});

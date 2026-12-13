// How news is shared between the two accounts (G1, 12-dic): StayLiquid only memecoins, VOID the rest of crypto,
// never the same coin on the same day in both. These are the coin helpers behind it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coinsIn, clashes } from "../src/reparto.js";

const set = (...xs) => new Set(xs);

test("names and tickers of the big coins are found in a headline", () => {
  assert.deepEqual(coinsIn("Bitcoin and Ethereum ETF inflows rise again"), set("BTC", "ETH"));
  assert.deepEqual(coinsIn("BTC slips while XRP and Dogecoin hold"), set("BTC", "XRP", "DOGE"));
  assert.deepEqual(coinsIn("Solana memecoins surge as Bonk, Pepe and dogwifhat rally"), set("SOL", "BONK", "PEPE", "WIF"));
});

test("cashtags count as coins", () => {
  assert.deepEqual(coinsIn("$FARTCOIN and $SOL lead the day"), set("FARTCOIN", "SOL"));
});

test("ordinary words are not coins", () => {
  assert.deepEqual(coinsIn("Fed holds rates; solar panels and ethernet cables get pricier"), set());
  assert.deepEqual(coinsIn("El sol sale para todos"), set(), "Spanish «sol» is not SOL");
});

test("two headlines clash only when they share a coin", () => {
  assert.equal(clashes(set("BTC", "ETH"), set("ETH")), true);
  assert.equal(clashes(set("BONK"), set("BTC")), false);
  assert.equal(clashes(set(), set("BTC")), false);
});

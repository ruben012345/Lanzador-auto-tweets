// Cómo se reparten las noticias entre las dos cuentas (G1, 12-dic): StayLiquid solo memecoins, VOID el resto de
// cripto, y nunca la misma moneda el mismo día en las dos. Aquí, las monedas de un titular.

// Nombre o ticker → moneda. Los tickers que son palabras corrientes («sol», «eth» en «ethernet») solo cuentan
// en mayúsculas o con $ delante.
const NAMES = {
  BTC: ["bitcoin"], ETH: ["ethereum", "ether"], SOL: ["solana"], XRP: ["xrp", "ripple"], DOGE: ["dogecoin"],
  BNB: ["bnb"], ADA: ["cardano"], TRX: ["tron"], TON: ["toncoin"], AVAX: ["avalanche"], LINK: ["chainlink"],
  PEPE: ["pepe"], BONK: ["bonk"], WIF: ["dogwifhat"], SHIB: ["shiba inu", "shiba"], FLOKI: ["floki"],
  TRUMP: ["trump coin", "$trump"], FARTCOIN: ["fartcoin"], POPCAT: ["popcat"]
};
const TICKERS = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ADA", "AVAX", "SHIB", "WIF", "USDT", "USDC"];

const word = w => new RegExp(`(^|[^a-z0-9$])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`, "i");
const NAME_PATTERNS = Object.entries(NAMES).flatMap(([coin, names]) => names.map(n => [coin, word(n)]));

export function coinsIn(text) {
  const t = String(text || "");
  const found = new Set();
  for (const [coin, re] of NAME_PATTERNS) if (re.test(t)) found.add(coin);
  for (const ticker of TICKERS) if (new RegExp(`(^|[^A-Za-z0-9])\\$?${ticker}(?![A-Za-z0-9])`).test(t)) found.add(ticker);
  for (const m of t.matchAll(/(?:^|[^A-Za-z0-9])\$([A-Za-z][A-Za-z0-9]{1,14})\b/g)) found.add(m[1].toUpperCase());
  return found;
}

export function clashes(a, b) {
  for (const coin of a) if (b.has(coin)) return true;
  return false;
}

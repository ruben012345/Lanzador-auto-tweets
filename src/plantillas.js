// Plantillas del bot de StayLiquid en X. Las aprueba una persona (Jorge, marketing) antes de que salgan.
// Siguen las condiciones que la regla 4 de la oficina de StayLiquid (tras el PR #67) pone a las operaciones de su bot. Estas
// son de una wallet que se sigue: si se pueden publicar lo deciden los tres socios. Hasta entonces, apagado (tradeTweets: off).
//   · nada de «copy the bot»; una operación suelta, también solo las ganadoras, si es real y comprobable y
//     enlaza el historial público, con ganancias y pérdidas;
//   · cada cifra con su fuente (el historial público) y diciendo si es bruta o neta; sin proyectar;
//   · el aviso de riesgo de la plantilla aprobada (RISK_NOTICE);
//   · nada de promesas de rentabilidad, de «sin riesgo» ni de consejo de inversión;
//   · de la custodia, solo lo cierto: en la copia manual, cada orden la firma el usuario en su wallet.
//
// Las cifras salen de stayliquid.tech/api/copy/history: el SOL de cada swap de la wallet, sin las comisiones
// de red ni la renta de Solana. Por eso el total se dice bruto («gross»).

const HOUR = 3600000;

// Resumen de las operaciones cerradas en la ventana, ganen o pierdan. Del recuento y del total solo quedan fuera las
// que no tienen un resultado conocido (computeCloses las da sin ganancia): cuántas son lo dicen el tweet y los hechos.
// Solo el mejor y el peor % dejan fuera las compras de menos de minSol (en las dos direcciones): con una compra
// diminuta el % no dice nada. Cuántas se dejaron fuera queda en los hechos del panel.
export function summarizeCloses(closes, { now = Date.now(), windowHours = 24, minSol = 0 } = {}) {
  const since = now - windowHours * HOUR;
  const closed = (closes || []).filter(c => c.closeAt >= since && c.closeAt <= now);
  const inWindow = closed
    .filter(c => Number.isFinite(c.profit) && Number.isFinite(c.pct))
    .sort((a, b) => b.closeAt - a.closeAt);
  if (!inWindow.length) return null;
  const sized = inWindow.filter(c => c.cost >= minSol).map(c => c.pct);
  return {
    n: inWindow.length,
    wins: inWindow.filter(c => c.profit > 0).length,
    losses: inWindow.filter(c => c.profit < 0).length,
    flat: inWindow.filter(c => c.profit === 0).length,
    unknown: closed.length - inWindow.length,
    sumSol: inWindow.reduce((sum, c) => sum + c.profit, 0),
    bestPct: sized.length ? Math.max(...sized) : null,
    worstPct: sized.length ? Math.min(...sized) : null,
    leftOutOfRange: inWindow.length - sized.length,
    minSol,
    lastSig: inWindow[0].sig,
    lastPct: inWindow[0].pct,
    lastSol: inWindow[0].profit,
    windowHours,
    until: now
  };
}

const signed = (value, digits, es) => {
  const fixed = Math.abs(value).toFixed(digits);
  const sign = Number(fixed) === 0 ? "" : value > 0 ? "+" : "-";
  return sign + (es ? fixed.replace(".", ",") : fixed);
};
const pct = (value, es) => `${signed(value, 1, es)}${es ? " %" : "%"}`;
const sol = (value, es) => signed(value, 3, es);

// La hora a la que se calcularon las cifras: el tweet puede salir más tarde y sigue siendo cierto.
const hhmm = ms => new Date(ms).toISOString().slice(11, 16);
const hasRange = stats => stats.bestPct !== null && stats.bestPct !== undefined;

// Regla 4 de la oficina (tras el PR #67): un tweet de operaciones lleva el aviso de riesgo de su plantilla aprobada
// y enlaza el historial público, con ganancias y pérdidas. Los dos textos los aprueba Jorge; si cambian aquí, cambia
// también la comprobación de frenos.js (tradeTweetProblems), que los busca tal cual.
// El enlace que sigue a HISTORY_LINE es la fuente de la cifra. No se dice «completo»: la web detalla unas 300
// operaciones y de las anteriores solo da los totales.
export const RISK_NOTICE = {
  en: "High risk: you can lose it all. Not investment advice.",
  es: "Alto riesgo: puedes perderlo todo. No es consejo de inversión."
};
export const HISTORY_LINE = {
  en: "Source, trade log, wins and losses:",
  es: "Fuente, con ganancias y pérdidas:"
};
// Qué son las operaciones: la web dice desde el 7-dic que el historial es el de una wallet real de otra persona que
// StayLiquid sigue, no una estrategia suya (commit 89cad06 de la web). El tweet dice lo mismo.
const WHOSE = { en: "Wallet we follow, not our strategy", es: "Wallet que seguimos, no es estrategia nuestra" };

// Los modos del tweet de operaciones (Ajustes): apagado, el resumen de 24 h, cada operación cerrada o solo las
// ganadoras. Por defecto, apagado. Ninguno sale solo: los tweets de operaciones siempre esperan a una persona.
export const TRADE_TWEET_MODES = ["off", "summary", "each", "wins"];

const tail = es => `${RISK_NOTICE[es ? "es" : "en"]}\n${HISTORY_LINE[es ? "es" : "en"]}`;
// Cabe con el enlace que el bot añade en otra línea (X cuenta cualquier enlace como 23).
const fitsWithLink = text => [...text].length + 1 + 23 <= 280;
// La primera versión que cabe; si no cabe ninguna, la última, que es la más corta.
const firstThatFits = versions => versions.find(fitsWithLink) ?? versions.at(-1);

// El tweet del terminal en vivo (sin el enlace: el bot lo añade en otra línea, y es el registro de operaciones).
export function terminalTweet(stats, { language = "en" } = {}) {
  const es = language === "es";
  const h = stats.windowHours || 24;
  const at = hhmm(stats.until ?? Date.now());
  // Las cerradas sin resultado conocido no están en las cifras: se dicen siempre, nunca se quitan para que quepa.
  const more = stats.unknown ? (es ? `; ${stats.unknown} más sin cifra conocida` : ` (${stats.unknown} more, result unknown)`) : "";
  if (es) {
    const head = `${WHOSE.es}, ${h} h hasta ${at} UTC:`;
    if (stats.n === 1) {
      const how = stats.lastSol > 0 ? "con ganancia" : stats.lastSol < 0 ? "con pérdida" : "a cero";
      const one = (gross, closed = "operación cerrada") => `${head} 1 ${closed} ${how}: ${pct(stats.lastPct, true)} ` +
        `(${sol(stats.lastSol, true)} SOL, ${gross}${more}).\n${tail(es)}`;
      return firstThatFits([one("bruto sin comisiones de red"), one("bruto"), one("bruto", "cerrada")]);
    }
    const counts = [`${stats.wins} ${stats.wins === 1 ? "gana" : "ganan"}`, `${stats.losses} ${stats.losses === 1 ? "pierde" : "pierden"}`];
    if (stats.flat) counts.push(`${stats.flat} a cero`);
    const range = hasRange(stats) ? ` Mejor ${pct(stats.bestPct, true)}, peor ${pct(stats.worstPct, true)}.` : "";
    const build = (r, closed = "operaciones cerradas") => `${head} ${stats.n} ${closed} (${counts.join(", ")}${more}). ` +
      `Total bruto ${sol(stats.sumSol, true)} SOL.${r}\n${tail(es)}`;
    // Mejor y peor son lo único que sobra: si no cabe, se quitan antes que el aviso, la fuente o las que faltan.
    return firstThatFits([build(range), build(""), build("", "cerradas")]);
  }
  const head = `${WHOSE.en}, ${h}h to ${at} UTC:`;
  if (stats.n === 1) {
    const how = stats.lastSol > 0 ? "in profit" : stats.lastSol < 0 ? "at a loss" : "flat";
    const one = gross => `${head} 1 trade closed ${how}: ${pct(stats.lastPct)} (${sol(stats.lastSol)} SOL, ${gross})${more}.\n${tail(es)}`;
    return firstThatFits([one("gross: before network fees"), one("gross")]);
  }
  const flat = stats.flat ? `, ${stats.flat} flat` : "";
  const range = hasRange(stats) ? ` Best ${pct(stats.bestPct)}, worst ${pct(stats.worstPct)}.` : "";
  const build = (r, gross = "gross of network fees") => `${head} ${stats.n} trades closed, ${stats.wins} in profit, ` +
    `${stats.losses} at a loss${flat}${more}. Total ${sol(stats.sumSol)} SOL, ${gross}.${r}\n${tail(es)}`;
  return firstThatFits([build(range), build(range, "gross"), build(""), build("", "gross")]);
}

// Las operaciones que tienen su propio tweet: las cerradas en la ventana, de al menos minSol (con una compra
// diminuta el % no dice nada), y con winsOnly solo las que ganan. La más antigua primero.
export function pickTradeCloses(closes, { now = Date.now(), windowHours = 24, minSol = 0, winsOnly = false } = {}) {
  const since = now - windowHours * HOUR;
  return (closes || [])
    .filter(c => c.closeAt >= since && c.closeAt <= now && Number.isFinite(c.profit) && Number.isFinite(c.pct))
    .filter(c => c.cost >= minSol && (!winsOnly || c.profit > 0))
    .sort((a, b) => a.closeAt - b.closeAt);
}

// Una operación real, con la hora de cierre para buscarla en el registro (sin el enlace: el bot lo añade en otra
// línea). No lleva «tx»: el identificador que da la web es suyo, no una transacción de Solana.
export function tradeTweet(close, { language = "en" } = {}) {
  const es = language === "es";
  if (es) {
    return `${WHOSE.es}: operación cerrada a las ${hhmm(close.closeAt)} UTC: ` +
      `${pct(close.pct, true)} (${sol(close.profit, true)} SOL, bruto sin comisiones de red).\n${tail(es)}`;
  }
  return `${WHOSE.en}: trade closed ${hhmm(close.closeAt)} UTC: ` +
    `${pct(close.pct)} (${sol(close.profit)} SOL, gross: before network fees).\n${tail(es)}`;
}

// Lo que el panel enseña junto al tweet de una operación, y la línea «stats:» para rehacerlo.
export function tradeFacts(close) {
  const { mint, sig, cost, proceeds, profit, pct: p, openAt, closeAt } = close;
  return [
    `Closed trade ${hhmm(closeAt)} UTC: ${pct(p)} (${sol(profit)} SOL on ${cost} SOL bought)`,
    `StayLiquid's own id for it, not a Solana transaction: ${sig}`,
    "Gross: swap amounts before Solana network fees",
    "Source: the public history of the wallet StayLiquid follows (stayliquid.tech/api/copy/history)",
    `stats: ${JSON.stringify({ kind: "trade", mint, sig, cost, proceeds, profit, pct: p, openAt, closeAt })}`
  ];
}

// Lo que el panel enseña junto al tweet, y lo que hace falta para rehacerlo (la línea «stats:»).
export function terminalFacts(stats) {
  return [
    `Live terminal, ${stats.windowHours}h to ${hhmm(stats.until ?? Date.now())} UTC: ${stats.n} closed trades (${stats.wins} in profit, ${stats.losses} at a loss, ${stats.flat || 0} flat)`,
    `Total ${sol(stats.sumSol)} SOL, gross: swap amounts before Solana network fees, ` + (stats.unknown
      ? `${stats.unknown} closed trade(s) left out: the page does not list all their buys and sales, so the result is unknown`
      : "every closed trade counted"),
    hasRange(stats)
      ? `Best ${pct(stats.bestPct)}, worst ${pct(stats.worstPct)}; ${stats.leftOutOfRange || 0} trade(s) below ${stats.minSol} SOL left out of best and worst only`
      : `No best or worst: every trade was below ${stats.minSol} SOL`,
    "Source: the public history of the wallet StayLiquid follows (stayliquid.tech/api/copy/history)",
    `stats: ${JSON.stringify(stats)}`
  ];
}

// Lee la línea «stats:» de los hechos guardados de un tweet del terminal.
export function statsFromFacts(summary) {
  const line = String(summary || "").split("\n").find(l => l.startsWith("stats: "));
  if (!line) return null;
  try { return JSON.parse(line.slice(7)); } catch { return null; }
}

export const PROMO_ANGLES = [
  "Explain what StayLiquid is in one punchy line and invite people to watch the live terminal.",
  "Mention that the live terminal shows the buys and sells of a wallet that StayLiquid follows, with a trade log anyone can open.",
  "Explain how the manual copy works: each order is signed by the user in their own wallet.",
  "Invite Solana memecoin traders to watch the live terminal and read the trade log for themselves."
];

export function promoFacts({ angle, recent = [] }) {
  return [
    "StayLiquid is a live terminal for Solana memecoins. It shows the buys and sells of a wallet that StayLiquid follows.",
    "That wallet belongs to a third party: its trades are not a StayLiquid strategy.",
    "The trade log is open to anyone: the latest trades one by one, the older ones as totals.",
    "In the manual copy, each order is signed by the user in their own wallet.",
    "Memecoins are very volatile: people can lose what they put in.",
    `Angle for this tweet: ${angle}`,
    recent.length ? `Do NOT repeat these previous promo tweets: ${recent.join(" || ").slice(0, 900)}` : ""
  ].filter(Boolean);
}

// Reglas del prompt para todo lo que escribe la IA en la cuenta de StayLiquid (promo y noticias).
export const SL_PROMPT_RULES = [
  "- Voice: confident crypto-native trader, punchy and fun but credible. At most one emoji.",
  "- The only brand you mention is StayLiquid. Never mention other platforms, exchanges, launchpads or wallets (no pump.fun, Pump fun, Raydium, Jupiter, Phantom, etc.).",
  "- Never promise profits or returns, never say or suggest that it is free of risk, and never present anything as investment advice.",
  "- The trades on the terminal belong to a third-party wallet that StayLiquid follows: never call them ours, our bot's or our strategy.",
  "- Never invite people to copy the bot or its trades, and never cite profit figures or single winning trades.",
  "- About custody, say only what the facts say."
];

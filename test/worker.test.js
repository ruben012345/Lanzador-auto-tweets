// The Worker end to end through its own fetch handler: D1 is SQLite in memory (helpers/d1.js),
// Workers AI and the outside web are doubles. No network, no X.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { fakeD1 } from "./helpers/d1.js";

register("./helpers/loader.mjs", import.meta.url);
const { default: worker, Ticker, computeCloses } = await import("../src/index.js");
const { summarizeCloses, terminalFacts } = await import("../src/plantillas.js");

const DB = fakeD1();              // one database: the Worker creates its tables once per module
const TOKEN = "test-admin-token";
const RSS_URL = "https://noticierovoid.com/rss.xml";
const HISTORY_URL = "https://stayliquid.tech/api/copy/history";
const realFetch = globalThis.fetch;

let aiAnswers = [];               // what Workers AI answers, in order; the last one repeats
let aiCalls = 0;
let rssItems = [];
let historyItems = [];

const AI = {
  run: async () => {
    aiCalls++;
    const text = aiAnswers.length > 1 ? aiAnswers.shift() : (aiAnswers[0] ?? "");
    return { response: text };
  }
};

function rss(items) {
  const body = items.map(i => `<item><title>${i.title}</title><link>${i.link}</link><description>${i.description || ""}</description><pubDate>${new Date().toUTCString()}</pubDate></item>`).join("");
  return `<?xml version="1.0"?><rss><channel>${body}</channel></rss>`;
}

const HEARTBEAT = "https://heartbeat.test/beat";
let heartbeats = 0;
let heartbeatDown = false;
let xPosts = [];

globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === RSS_URL) return new Response(rss(rssItems), { headers: { "content-type": "application/rss+xml" } });
  if (url === HISTORY_URL) return Response.json({ items: historyItems });
  if (url === HEARTBEAT) {
    heartbeats++;
    if (heartbeatDown) throw new TypeError("network down");
    return new Response("ok");
  }
  if (url === "https://api.x.com/2/tweets") {
    xPosts.push(JSON.parse(init.body));
    return Response.json({ data: { id: String(1000 + xPosts.length) } }, { status: 201 });
  }
  throw new Error(`unexpected fetch in a test: ${url}`);
};
after(() => { globalThis.fetch = realFetch; });

// Fake X credentials (names from the Worker's secrets; the values are test strings).
const X_ENV = { SL_X_CONSUMER_KEY: "test-consumer-key", SL_X_CONSUMER_SECRET: "test-consumer-secret", SL_X_ACCESS_TOKEN: "test-access-token", SL_X_ACCESS_TOKEN_SECRET: "test-access-secret" };

async function api(path, body = {}, bot = "stayliquid", extraEnv = {}) {
  const request = new Request(`https://launcher.test${path}?bot=${bot}`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const response = await worker.fetch(request, { DB, AI, ADMIN_TOKEN: TOKEN, ...extraEnv }, { waitUntil() {} });
  return response.json();
}

const rows = sql => DB.sql.prepare(sql).all();

function insertTweet({ text, mode = "manual", status = "pending", articleUrl, topic, summary = null }) {
  DB.sql.prepare(
    "INSERT INTO tweets(bot, text, mode, status, article_url, article_title, article_summary, topic, created_at) VALUES('stayliquid', ?, ?, ?, ?, 'test', ?, ?, ?)"
  ).run(text, mode, status, articleUrl, summary, topic, new Date().toISOString());
}

beforeEach(async () => {
  await api("/api/config", {});   // creates the tables on the first call
  for (const table of ["tweets", "tw_log", "tw_locks", "tw_config"]) DB.sql.exec(`DELETE FROM ${table}`);
  aiAnswers = [];
  aiCalls = 0;
  rssItems = [];
  historyItems = [];
  heartbeats = 0;
  heartbeatDown = false;
  xPosts = [];
});

const NEWS = { title: "Bitcoin and Ethereum ETF inflows rise again", link: "https://noticierovoid.com/news/etf-inflows", description: "Crypto funds saw inflows." };
const MEME_NEWS = { title: "Memecoin frenzy: Bonk and dogwifhat surge on Solana", link: "https://noticierovoid.com/news/meme-frenzy", description: "Memecoins rally." };
const BREAKS_BRAKES = "Memecoins keep climbing this week, so copy the bot today and ride it with us.";

test("a news text that breaks the brakes twice is kept in Errores and the AI is not paid again for it", async () => {
  rssItems = [MEME_NEWS];
  aiAnswers = [BREAKS_BRAKES];
  const first = await api("/api/generate", { count: 1, mode: "manual", topic: "memecoins" });
  assert.equal(first.ok, false);
  assert.equal(aiCalls, 2);
  const stored = rows("SELECT status, article_url, error, scheduled_at FROM tweets");
  assert.equal(stored.length, 1);
  assert.equal(stored[0].status, "error");
  assert.equal(stored[0].article_url, MEME_NEWS.link);
  assert.equal(stored[0].scheduled_at, null);
  assert.match(stored[0].error, /^No se publica: invita a copiar el bot/);

  await api("/api/generate", { count: 1, mode: "manual", topic: "memecoins" });
  assert.equal(aiCalls, 2, "the same article went back to the AI");
});

test("brakes broken first and an empty answer next still keeps the text in Errores", async () => {
  rssItems = [MEME_NEWS];
  aiAnswers = [BREAKS_BRAKES, ""];
  await api("/api/generate", { count: 1, mode: "manual", topic: "memecoins" });
  const stored = rows("SELECT status, text FROM tweets");
  assert.equal(stored.length, 1);
  assert.equal(stored[0].status, "error");
  assert.match(stored[0].text, /copy the bot/);
});

test("a short text that breaks the brakes, then an empty answer, is kept in Errores and not paid for again", async () => {
  rssItems = [MEME_NEWS];
  aiAnswers = ["Copy the bot now", ""];   // under 20 characters
  await api("/api/generate", { count: 1, mode: "manual", topic: "memecoins" });
  assert.equal(aiCalls, 2);
  const stored = rows("SELECT status, text FROM tweets");
  assert.equal(stored.length, 1, "the short broken text was not kept, so its article stays free");
  assert.equal(stored[0].status, "error");
  assert.match(stored[0].text, /Copy the bot/);

  await api("/api/generate", { count: 1, mode: "manual", topic: "memecoins" });
  assert.equal(aiCalls, 2, "the same article went back to the AI");
});

const CLOSES = () => {
  const now = Date.now();
  return [
    { mint: "M1", side: "buy", sol: 1, tokens: 1000, at: now - 3 * 3600000, sig: "b1" },
    { mint: "M1", side: "sell", sol: 0.7, tokens: 1000, sellFrac: 1, at: now - 2 * 3600000, sig: "s1" },
    { mint: "M2", side: "buy", sol: 0.5, tokens: 1000, at: now - 2 * 3600000, sig: "b2" },
    { mint: "M2", side: "sell", sol: 0.9, tokens: 1000, sellFrac: 1, at: now - 3600000, sig: "s2" }
  ];
};
const OK_TEXT = "Watch every buy and sell of the bot on the live terminal: every trade, fully public.";

test("the trades tweet is off (Víctor, G1): no trades tweet even if the plan asks for one", async () => {
  historyItems = CLOSES();
  const saved = await api("/api/config", { topicPlan: { trades: 3, memecoins: 2, crypto: 2, promo: 1 } });
  assert.equal(saved.ok, true, saved.error);
  assert.equal(saved.config.topicPlan.trades, 0, "the plan still asks for trades tweets");
  const out = await api("/api/generate", { count: 1, mode: "manual", topic: "trades" });
  assert.equal(out.ok, false);
  assert.equal(rows("SELECT id FROM tweets").length, 0);
});

test("a normal StayLiquid round: memecoin news and promo, no trades and no other crypto news, within the brakes and 280 characters", async () => {
  rssItems = [NEWS, MEME_NEWS];
  historyItems = CLOSES();
  aiAnswers = [OK_TEXT];
  const out = await api("/api/generate", { count: 8, mode: "manual" });
  assert.equal(out.ok, true, out.error);
  const made = rows("SELECT topic, text, status, article_url FROM tweets ORDER BY id");
  const topics = new Set(made.map(t => t.topic));
  assert.ok(topics.has("memecoins"), "no memecoin tweet");
  assert.ok(topics.has("promo"), "no promo tweet");
  assert.ok(!topics.has("trades"), "a trades tweet was made");
  assert.ok(!made.some(t => t.article_url === NEWS.link), "StayLiquid took a non-memecoin crypto story");
  for (const t of made) {
    assert.equal(t.status, "pending");
    assert.ok([...t.text.replace(/https?:\/\/\S+/g, "x".repeat(23))].length <= 280, t.text);
  }
});

test("VOID takes the rest of crypto but never memecoin news", async () => {
  rssItems = [NEWS, MEME_NEWS];
  aiAnswers = ["Bitcoin and Ethereum funds pull in fresh money for a second week in a row."];
  const out = await api("/api/generate", { count: 8, mode: "manual" }, "void");
  assert.equal(out.ok, true, out.error);
  const links = rows("SELECT article_url FROM tweets WHERE bot='void'").map(r => r.article_url);
  assert.ok(links.includes(NEWS.link), "VOID skipped the crypto story");
  assert.ok(!links.includes(MEME_NEWS.link), "VOID took the memecoin story");
});

test("a coin still waiting in the other account's queue counts, however old the tweet is", async () => {
  DB.sql.prepare(
    "INSERT INTO tweets(bot, text, mode, status, article_url, article_title, topic, created_at) VALUES('void', 'x', 'auto', 'pending', ?, ?, 'crypto', ?)"
  ).run("https://noticierovoid.com/news/sol-old", "Solana ETF approved", new Date(Date.now() - 30 * 3600000).toISOString());
  rssItems = [{ title: "Solana memecoins: Pepe clones flood the chain", link: "https://noticierovoid.com/news/sol-memes", description: "Memecoin launches." }];
  aiAnswers = [OK_TEXT];
  await api("/api/generate", { count: 4, mode: "manual", topic: "memecoins" });
  assert.equal(rows("SELECT id FROM tweets WHERE bot='stayliquid'").length, 0, "StayLiquid took a coin VOID still has queued");
});

test("never the same coin on the same day in both accounts", async () => {
  DB.sql.prepare(
    "INSERT INTO tweets(bot, text, mode, status, article_url, article_title, topic, created_at) VALUES('void', 'x', 'auto', 'published', ?, ?, 'crypto', ?)"
  ).run("https://noticierovoid.com/news/sol-etf", "Solana ETF approved", new Date().toISOString());
  const SOL_MEME = { title: "Solana memecoins: Pepe clones flood the chain", link: "https://noticierovoid.com/news/sol-memes", description: "Memecoin launches." };
  const OTHER_MEME = { title: "Bonk and dogwifhat lead a quiet memecoin day", link: "https://noticierovoid.com/news/bonk-wif", description: "Memecoins." };
  rssItems = [SOL_MEME, OTHER_MEME];
  aiAnswers = [OK_TEXT];
  const out = await api("/api/generate", { count: 4, mode: "manual", topic: "memecoins" });
  assert.equal(out.ok, true, out.error);
  const links = rows("SELECT article_url FROM tweets WHERE bot='stayliquid'").map(r => r.article_url);
  assert.ok(links.includes(OTHER_MEME.link));
  assert.ok(!links.includes(SOL_MEME.link), "StayLiquid repeated a coin VOID already covered today");
});

const lastId = () => DB.sql.prepare("SELECT MAX(id) AS id FROM tweets").get().id;

test("an old AI trades tweet is not published", async () => {
  insertTweet({ text: "StayLiquid bot closed a +40% trade today", articleUrl: "stayliquid:trade:old3", topic: "trades" });
  const out = await api(`/api/tweets/${lastId()}/publish`);
  assert.equal(out.ok, false);
  assert.match(out.error, /operaciones está apagado/);
});

test("a hand-written tweet in the trades topic is not taken for an old AI trades tweet", async () => {
  const created = await api("/api/tweets/create", { text: "The live terminal shows every trade of the bot, wins and losses.", mode: "manual", topic: "trades" });
  assert.equal(created.ok, true, created.error);
  const out = await api(`/api/tweets/${lastId()}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(out.ok, true, out.error);
  assert.equal(xPosts.length, 1);
});

test("an old trades tweet edited by hand can go out: «edit it» is a real way out", async () => {
  insertTweet({ text: "StayLiquid bot closed a +40% trade today", articleUrl: "stayliquid:trade:old4", topic: "trades" });
  const id = lastId();
  const edited = await api(`/api/tweets/${id}/edit`, { text: "The live terminal shows every trade of the bot, wins and losses." });
  assert.equal(edited.ok, true, edited.error);
  const out = await api(`/api/tweets/${id}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(out.ok, true, out.error);
  assert.equal(xPosts.length, 1);
});

test("publishing sends one heartbeat after the tweet is on X", async () => {
  await api("/api/tweets/create", { text: "The live terminal shows every trade of the bot, wins and losses.", mode: "manual", topic: "promo" });
  const out = await api(`/api/tweets/${lastId()}/publish`, {}, "stayliquid", { ...X_ENV, HEARTBEAT_URL: HEARTBEAT });
  assert.equal(out.ok, true, out.error);
  assert.equal(xPosts.length, 1);
  assert.equal(heartbeats, 1);
  assert.equal(rows(`SELECT status FROM tweets WHERE id=${lastId()}`)[0].status, "published");
});

test("a heartbeat that fails never turns a published tweet into an error", async () => {
  heartbeatDown = true;
  await api("/api/tweets/create", { text: "The live terminal shows every trade of the bot, wins and losses.", mode: "manual", topic: "promo" });
  const out = await api(`/api/tweets/${lastId()}/publish`, {}, "stayliquid", { ...X_ENV, HEARTBEAT_URL: HEARTBEAT });
  assert.equal(out.ok, true, out.error);
  assert.equal(rows(`SELECT status FROM tweets WHERE id=${lastId()}`)[0].status, "published");
  const warn = rows("SELECT message FROM tw_log WHERE level='warn'").map(r => r.message).join(" | ");
  assert.match(warn, /latido de Better Stack no salió \(error de red/);
  assert.doesNotMatch(warn, /heartbeat\.test/, "the secret URL must never reach the log");
});

test("without HEARTBEAT_URL publishing works and sends no heartbeat", async () => {
  await api("/api/tweets/create", { text: "The live terminal shows every trade of the bot, wins and losses.", mode: "manual", topic: "promo" });
  const out = await api(`/api/tweets/${lastId()}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(out.ok, true, out.error);
  assert.equal(heartbeats, 0);
});

test("rewriting pending tweets skips one that cannot be rewritten and does the rest", async () => {
  insertTweet({ text: "Las memecoins suben otra vez según los datos del lunes para los que las siguen", articleUrl: MEME_NEWS.link, topic: "memecoins", summary: "Memecoins rally." });
  insertTweet({ text: "Las entradas en los ETF de bitcoin suben otra vez según los datos del lunes", articleUrl: NEWS.link, topic: "crypto", summary: "Crypto funds saw inflows." });
  aiAnswers = [BREAKS_BRAKES, BREAKS_BRAKES, "Bitcoin ETF inflows keep rising this week as crypto funds add more."];
  const out = await api("/api/rewrite-pending");
  assert.equal(out.ok, true, out.error);
  assert.equal(out.done, 1);
  assert.equal(out.skipped, 1);
  const news = rows(`SELECT text FROM tweets WHERE article_url='${NEWS.link}'`)[0];
  assert.match(news.text, /^Bitcoin ETF inflows/);
  const kept = rows(`SELECT text FROM tweets WHERE article_url='${MEME_NEWS.link}'`)[0];
  assert.match(kept.text, /^Las memecoins/);
});

// A trades tweet queued before the terminal was switched off: it carries its «stats:» line.
const TERMINAL_TEXT = "StayLiquid live terminal, 24h: 2 trades closed, 1 in profit, 1 at a loss.\nhttps://stayliquid.tech";
function queueTerminalTweet({ text = TERMINAL_TEXT, mode = "manual", status = "pending" } = {}) {
  const stats = summarizeCloses(computeCloses(CLOSES()), { now: Date.now(), windowHours: 24, minSol: 0.2 });
  insertTweet({ text, mode, status, articleUrl: `stayliquid:terminal:sig-${Math.random()}`, topic: "trades", summary: terminalFacts(stats).join("\n") });
  return lastId();
}
const row = id => rows(`SELECT * FROM tweets WHERE id=${id}`)[0];

test("a queued terminal tweet with its stats line never reaches X while the terminal is off", async () => {
  const id = queueTerminalTweet();
  const out = await api(`/api/tweets/${id}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(xPosts.length, 0, "a trades tweet reached X");
  assert.equal(out.ok, false);
  assert.equal(row(id).status, "error", "not marked as blocked");
  assert.match(row(id).error, /^No se publica: el tweet de operaciones está apagado/);
  assert.equal(row(id).text, TERMINAL_TEXT);
  assert.match(rows("SELECT message FROM tw_log WHERE level='warn'").map(r => r.message).join(" | "), /operaciones está apagado/);
});

test("the automatic clock does not publish a queued terminal tweet either, and marks it", async () => {
  await api("/api/config", { windowStart: 0, windowEnd: 24, minMinutesBetween: 0 });
  await api("/api/autopilot", { on: true });
  DB.sql.prepare("INSERT OR REPLACE INTO tw_config(key, value) VALUES('stayliquid:nextGenerationCheck', ?)").run(String(Date.now() + 3600000));
  const id = queueTerminalTweet({ mode: "auto" });
  DB.sql.prepare("UPDATE tweets SET scheduled_at=? WHERE id=?").run(new Date(Date.now() - 60000).toISOString(), id);
  const clock = new Ticker();
  clock.env = { DB, AI, ...X_ENV };
  clock.ctx = { storage: { setAlarm: async () => {}, put: async () => {} } };
  await clock.alarm();
  assert.equal(xPosts.length, 0, "a trades tweet reached X");
  assert.equal(row(id).status, "error");
  assert.match(row(id).error, /operaciones está apagado/);
});

test("Rewrite does not regenerate a trades tweet while the terminal is off", async () => {
  const id = queueTerminalTweet({ text: "old words" });
  const out = await api(`/api/tweets/${id}/rewrite`);
  assert.equal(out.ok, false, "the trades tweet was regenerated");
  assert.match(out.error, /operaciones está apagado/);
  assert.equal(row(id).text, "old words");
  assert.equal(aiCalls, 0);
});

test("Rewrite pending leaves trades tweets alone, and they do not use up the tries of a click", async () => {
  const spanish = "El bot de StayLiquid cerró una operación con ganancia para los que la siguen";
  const blocked = Array.from({ length: 6 }, () => queueTerminalTweet({ text: spanish, status: "error" }));
  insertTweet({ text: "Las entradas en los ETF de bitcoin suben otra vez según los datos del lunes", articleUrl: NEWS.link, topic: "memecoins", summary: "Crypto funds saw inflows." });
  aiAnswers = ["Bitcoin ETF inflows keep rising this week as crypto funds add more."];
  const out = await api("/api/rewrite-pending");
  assert.equal(out.ok, true, out.error);
  assert.equal(out.done, 1, "the trades tweets hid the news tweet");
  assert.equal(out.remaining, 0);
  for (const id of blocked) assert.equal(row(id).text, spanish);
});

test("saving a blocked trades tweet without changing it does not release it", async () => {
  const id = queueTerminalTweet();
  const saved = await api(`/api/tweets/${id}/edit`, { text: TERMINAL_TEXT });
  assert.equal(saved.ok, true, saved.error);
  await api(`/api/tweets/${id}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(xPosts.length, 0, "a trades tweet reached X");
});

test("a terminal tweet rewritten by a person becomes hand-written and can go out", async () => {
  const id = queueTerminalTweet();
  await api(`/api/tweets/${id}/edit`, { text: "The live terminal shows every trade of the bot: every trade, fully public." });
  const out = await api(`/api/tweets/${id}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(out.ok, true, out.error);
  assert.equal(xPosts.length, 1);
});

test("an AI news text with a gain figure is not queued, and a hand-written one is not published", async () => {
  rssItems = [MEME_NEWS];
  aiAnswers = ["Memecoins are wild today: we made $3k from the signal before lunch."];
  await api("/api/generate", { count: 1, mode: "manual", topic: "memecoins" });
  const stored = rows("SELECT status, error FROM tweets");
  assert.equal(stored[0].status, "error");
  assert.match(stored[0].error, /ganancias/);

  await api("/api/tweets/create", { text: "+250 % on our call this morning, the terminal shows it all.", mode: "manual", topic: "promo" });
  const out = await api(`/api/tweets/${lastId()}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(out.ok, false);
  assert.equal(xPosts.length, 0);
});

// --- Rule 4 after office PR #67: trades tweets come back, behind a switch, always by hand ---

const COPY_PAGE = "https://stayliquid.tech/copy-trading";

test("StayLiquid starts in manual mode with the trades tweets off", async () => {
  const out = await api("/api/config", {});
  assert.equal(out.config.newTweetsMode, "manual");
  assert.equal(out.config.tradeTweets, "off");
  assert.equal(out.config.topicPlan.trades, 0);
});

test("the trades switch only takes off, summary, each or wins", async () => {
  const bad = await api("/api/config", { tradeTweets: "always" });
  assert.equal(bad.ok, false);
  const good = await api("/api/config", { tradeTweets: "wins", topicPlan: { trades: 2, memecoins: 2, crypto: 0, promo: 1 } });
  assert.equal(good.ok, true, good.error);
  assert.equal(good.config.tradeTweets, "wins");
  assert.equal(good.config.topicPlan.trades, 2);
});

test("«wins» makes one tweet for the trade in profit and none for the loss, in manual even if asked for automatic", async () => {
  historyItems = CLOSES();
  await api("/api/config", { tradeTweets: "wins", topicPlan: { trades: 2, memecoins: 2, crypto: 0, promo: 1 } });
  const out = await api("/api/generate", { count: 4, mode: "auto", topic: "trades" });
  assert.equal(out.ok, true, out.error);
  const made = rows("SELECT text, mode, scheduled_at, status FROM tweets WHERE topic='trades'");
  assert.equal(made.length, 1);
  assert.equal(made[0].mode, "manual", "a trades tweet was queued to go out on its own");
  assert.equal(made[0].scheduled_at, null);
  assert.match(made[0].text, /\+80\.0%/);
  assert.ok(made[0].text.includes(COPY_PAGE), "no link to the full history");
  assert.equal(aiCalls, 0, "the AI wrote a trades tweet");
});

test("«each» makes a tweet for every closed trade, wins and losses", async () => {
  historyItems = CLOSES();
  await api("/api/config", { tradeTweets: "each", topicPlan: { trades: 4, memecoins: 2, crypto: 0, promo: 1 } });
  await api("/api/generate", { count: 4, mode: "manual", topic: "trades" });
  const texts = rows("SELECT text FROM tweets WHERE topic='trades'").map(r => r.text).join(" | ");
  assert.match(texts, /\+80\.0%/);
  assert.match(texts, /-30\.0%/);
});

test("a person publishes a trades tweet by hand and it reaches X", async () => {
  historyItems = CLOSES();
  await api("/api/config", { tradeTweets: "wins", topicPlan: { trades: 2, memecoins: 2, crypto: 0, promo: 1 } });
  await api("/api/generate", { count: 1, mode: "manual", topic: "trades" });
  const out = await api(`/api/tweets/${lastId()}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(out.ok, true, out.error);
  assert.equal(xPosts.length, 1);
});

test("a trades tweet cannot be switched to automatic", async () => {
  historyItems = CLOSES();
  await api("/api/config", { tradeTweets: "wins", topicPlan: { trades: 2, memecoins: 2, crypto: 0, promo: 1 } });
  await api("/api/generate", { count: 1, mode: "manual", topic: "trades" });
  const id = lastId();
  const out = await api(`/api/tweets/${id}/mode`, { mode: "auto" });
  assert.equal(out.ok, false);
  assert.match(out.error, /a mano/);
  assert.equal(row(id).mode, "manual");
});

test("the clock never publishes a trades tweet, even with the switch on", async () => {
  historyItems = CLOSES();
  await api("/api/config", { tradeTweets: "wins", windowStart: 0, windowEnd: 24, minMinutesBetween: 0, topicPlan: { trades: 2, memecoins: 2, crypto: 0, promo: 1 } });
  await api("/api/generate", { count: 1, mode: "manual", topic: "trades" });
  const id = lastId();
  DB.sql.prepare("UPDATE tweets SET mode='auto', scheduled_at=? WHERE id=?").run(new Date(Date.now() - 60000).toISOString(), id);
  await api("/api/autopilot", { on: true });
  DB.sql.prepare("INSERT OR REPLACE INTO tw_config(key, value) VALUES('stayliquid:nextGenerationCheck', ?)").run(String(Date.now() + 3600000));
  const clock = new Ticker();
  clock.env = { DB, AI, ...X_ENV };
  clock.ctx = { storage: { setAlarm: async () => {}, put: async () => {} } };
  await clock.alarm();
  assert.equal(xPosts.length, 0, "a trades tweet went out without a person");
  assert.equal(row(id).status, "error");
  assert.match(row(id).error, /a mano/);
});

test("a queued trades tweet that lost its risk notice is not published", async () => {
  historyItems = CLOSES();
  await api("/api/config", { tradeTweets: "wins", topicPlan: { trades: 2, memecoins: 2, crypto: 0, promo: 1 } });
  await api("/api/generate", { count: 1, mode: "manual", topic: "trades" });
  const id = lastId();
  DB.sql.prepare("UPDATE tweets SET text=replace(text, 'Not investment advice.', '') WHERE id=?").run(id);
  const out = await api(`/api/tweets/${id}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(out.ok, false);
  assert.equal(xPosts.length, 0);
  assert.match(row(id).error, /aviso de riesgo/);
});

test("«summary» brings back the 24 h terminal with the notice and the full history link", async () => {
  historyItems = CLOSES();
  await api("/api/config", { tradeTweets: "summary", topicPlan: { trades: 1, memecoins: 2, crypto: 0, promo: 1 } });
  const out = await api("/api/generate", { count: 1, mode: "manual", topic: "trades" });
  assert.equal(out.ok, true, out.error);
  const t = rows("SELECT text, mode FROM tweets WHERE topic='trades'")[0];
  assert.match(t.text, /2 trades closed/);
  assert.ok(t.text.includes(COPY_PAGE));
  assert.equal(t.mode, "manual");
  const pub = await api(`/api/tweets/${lastId()}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(pub.ok, true, pub.error);
});

test("switching the trades tweets off again stops the ones already queued", async () => {
  historyItems = CLOSES();
  await api("/api/config", { tradeTweets: "wins", topicPlan: { trades: 2, memecoins: 2, crypto: 0, promo: 1 } });
  await api("/api/generate", { count: 1, mode: "manual", topic: "trades" });
  await api("/api/config", { tradeTweets: "off" });
  const out = await api(`/api/tweets/${lastId()}/publish`, {}, "stayliquid", X_ENV);
  assert.equal(out.ok, false);
  assert.equal(xPosts.length, 0);
  assert.match(out.error, /operaciones está apagado/);
});

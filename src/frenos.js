// Frenos de los tweets de StayLiquid (regla 4 de la oficina de StayLiquid).
// Un tweet que los rompe no se pone en cola ni se publica: va a errores con el motivo.
// Las plantillas y el prompt ya los evitan; esto es la red de seguridad, también para tweets viejos de la cola.
import { RISK_NOTICE, HISTORY_LINE } from "./plantillas.js";

// X convierte en enlace cualquier dominio aunque no lleve https:// (pump.fun, x.com...), y eso lo cobra como enlace.
export const BARE_DOMAIN = /(^|[^\w@/.-])((?:[a-z0-9-]+\.)+(?:com|net|org|io|fun|tech|xyz|app|ai|co|dev|gg|so|me|finance|money|exchange|trade|news|info|tv|ly|to|sh|us|uk|es|cc|pro|bot|lol|meme|sol|wtf))(?![\w-])/gi;

const withoutUrls = text => String(text).replace(/https?:\/\/\S+/gi, " ");

export function hasLink(text) {
  return /https?:\/\/\S+/i.test(text) || new RegExp(BARE_DOMAIN.source, "i").test(withoutUrls(text));
}

// Quita los dominios sueltos que escribe la IA (pump.fun → Pump fun) para que X no los convierta en enlace.
// Los enlaces completos (https://...) que pone el bot a propósito se respetan.
export function stripBareDomains(text) {
  return String(text).split(/(https?:\/\/\S+)/i).map((part, i) => i % 2 ? part : part.replace(BARE_DOMAIN, (_, pre, domain) => {
    if (/^pump\.fun$/i.test(domain)) return `${pre}Pump fun`;
    if (/^stayliquid\./i.test(domain)) return `${pre}StayLiquid`;
    // «profit.Sol»: falta el espacio tras un punto, no es un dominio. Se pone el espacio y se guarda la palabra.
    const dot = domain.lastIndexOf(".");
    if (/^[A-Z]/.test(domain.slice(dot + 1))) return `${pre}${stripBareDomains(domain.slice(0, dot))}. ${domain.slice(dot + 1)}`;
    const name = domain.split(".")[0];
    return pre + name.charAt(0).toUpperCase() + name.slice(1);
  })).join("");
}

// Cifras de ganancia (regla 4: sin testimonios de ganancias ni promesas de rentabilidad). Solo las atribuidas a
// operaciones, usuarios, al bot o a una llamada: los datos de mercado de un token (precio, capitalización, volumen,
// «up 12% in 24h») son noticia y pasan.
const MULT = "(?:\\d[\\d.,]*x|x\\d+)\\b";
const PCT = "\\d[\\d.,]*\\s?%";
const MONEY = `(?:[$€]\\s?\\d[\\d.,]*\\s?[kmb]?\\b|\\d[\\d.,]*\\s?(?:[$€]|(?:SOL|USDC|USD|dollars|euros|d[oó]lares)\\b)|${MULT})`;
const FIG = `\\+?\\s?(?:${MONEY}|${PCT})`;
// «makes a $10M market cap debut», «made $2M in fees»: la cifra es del mercado, no una ganancia.
const NOT_MARKET = "(?![\\d.,]*\\s?[kmb]?\\s*(?:market[\\s-]?cap|mcap|volume|liquidity|in\\s+(?:fees|volume|liquidity)|(?:buy|bet|purchase|burn)\\b))";
const FILLER = "(?:(?:a|an|over|about|nearly|around|another)\\s+){0,2}";
const gain = source => new RegExp(source, "i");

const GAIN_PATTERNS = [
  /\b(?:pnl|p&l|roi)\b/i,
  /\bprofits?\s+of\b/i,
  // «made $3k», «banked 12 SOL»
  gain(`\\b(?:made|makes|making|earned|earns|netted|nets|pocketed|pockets|banked|banks|banking|bagged|bagging|cashed\\s+out|locked\\s+in|booked)\\s+${FILLER}${FIG}${NOT_MARKET}`),
  // «turned $500 into $20k»
  gain(`\\bturn(?:s|ed|ing)?\\s+${FIG}\\s+into\\b`),
  // «+250 % on our call», «10x from the signal»
  gain(`${FIG}(?:\\s+in\\s+(?:\\w+\\s+){0,2}?(?:minutes?|hours?|days?|weeks?))?\\s+(?:(?:up|gains?|profit)\\s+)?(?:on|from|with|off|via|thanks\\s+to|following|copying)\\s+(?:(?:our|the|this|that|a|one|my|its)\\s+(?:\\w+\\s+)?)?(?:call|signal|trade|bot|alert|tip|entry|pick|stayliquid)s?\\b(?!\\s+(?:volume|war))`),
  // «the bot is up 300%», «our call did 5x», «users are up 40%»
  gain(`\\b(?:bot|stayliquid|call|signal|(?:a|this|one|our)\\s+(?:trader|user|member)|users|members|followers|we|I)(?:'s|'re|'ve)?\\s+(?:(?:is|are|was|were|has|have|just|already|now)\\s+){0,2}(?:up|hit|hits|did|does|closed|closes|returned|returns|delivered|delivers|printed|prints|gained|gains|made|makes|won|wins)\\s+${FILLER}${FIG}${NOT_MARKET}`),
  // «+250% gains for our followers», «best trade of the week: +80%», «our call: 10x»
  gain(`${FIG}\\s+(?:gains?|profits?)\\s+for\\s+(?:(?:our|the)\\s+)?(?:followers|members|users)\\b`),
  gain(`\\b(?:best|winning)\\s+(?:trade|call)\\b[^.!?\\n]{0,30}?${FIG}`),
  gain(`\\b(?:our|the\\s+bot's)\\s+(?:call|trade|signal)s?\\s*:\\s*${FIG}`),
  // «a +40% trade», «180% profit», «Profits: +3 SOL». Un importe sin signo delante de «trade» es su tamaño, no una ganancia.
  gain(`(?:${PCT}|${MULT}|\\+\\s?${MONEY})[\\s-]+(?:(?:gross|net)\\s+)?(?:trade(?!\\s+(?:volume|war))|call(?!\\s+option))s?\\b`),
  gain(`${FIG}[\\s-]+(?:(?:gross|net)\\s+)?(?:win|winner|profit|return|payday)s?\\b`),
  gain(`\\bprofits?\\s*(?::|hits?|reach(?:es|ed)?)\\s*${FIG}`),
  // Lo mismo en español
  gain(`\\b(?:bot|señal|llamada|usuarios?)\\s+(?:(?:ya|ha|han)\\s+)?(?:ganó|ganaron|ganado|gana|sube|subió|lleva|hizo|logró)\\s+(?:un\\s+)?${FIG}`),
  gain(`\\bganamos\\s+(?:un\\s+)?${FIG}`),
  gain(`\\b(?:gan[óo]|ganamos|ganaron|sac[óo]|sacamos|sacaron|se\\s+llev[óo]|embols[óo]|convirti[óo])\\s+(?:(?:unos|casi|m[aá]s\\s+de|otros)\\s+)?\\+?\\s?${MONEY}`),
  gain(`${FIG}\\s+(?:en|con|de|gracias\\s+a)\\s+(?:nuestra|nuestro|la|el|esta|este|una|un)\\s+(?:señal|llamada|operaci[oó]n|bot|alerta|entrada)`),
  gain(`\\b(?:ganancias?|beneficios?|rentabilidad(?:es)?)\\s+(?:del?\\s+)?${FIG}`),
  gain(`${FIG}\\s+de\\s+(?:ganancia|beneficio|rentabilidad)`)
];

const RULES = [
  { why: "cifra de ganancias atribuida a operaciones, usuarios, al bot o a una llamada (regla 4)", patterns: GAIN_PATTERNS },
  {
    why: "invita a copiar el bot («copy the bot»)",
    patterns: [
      /\bcop(?:y|ies|ying)\s+(?:the\s+|our\s+|this\s+)?(?:stayliquid\s+)?(?:trading\s+)?bot\b/i,
      /\bcopy(?:ing)?\s+(?:it|them|its\s+trades?|every\s+trade|each\s+trade|the\s+trades?|its\s+moves|our\s+trades?|my\s+trades?)\b/i,
      /\bcopy[\s-]?trad(?:e|es|ed|ing|er|ers)\b/i,
      /\bmirror(?:ing)?\s+(?:the|our)\s+(?:stayliquid\s+)?bot\b/i,
      /\bcopi(?:a|ar|ad|en|ando)\s+(?:el|al)\s+(?:bot|robot)\b/i,
      /\bc[oó]pia(?:lo|los|la|las)\b/i,
      /\bcopi(?:a|ar|ad|en)\s+(?:sus|cada|nuestras|las)\s+operaci[oó]n(?:es)?\b/i
    ]
  },
  {
    // La regla 3 ya deja promocionarlo (G1); si se hace en X lo decide marketing (Jorge) y llega en otro PR.
    why: "nombra el Auto Copy: su promoción en X la decide marketing antes",
    patterns: [/\bauto[\s-]?cop(?:y|ia)\b/i]
  },
  {
    why: "dice que StayLiquid nunca tiene tus fondos o tus claves («never holds your funds», «sin custodia»), y el Autopilot los custodia (regla 3)",
    patterns: [
      /\b(?:never|don'?t|do\s+not|doesn'?t|does\s+not|won'?t|will\s+not)\s+(?:holds?|have|has|touch(?:es)?|custod(?:y|ies)|keeps?)\s+(?:your|users?'?|user's|the|any)\s+(?:funds|money|crypto|coins|sol)\b/i,
      /\b(?:never|don'?t|do\s+not|doesn'?t|does\s+not|won'?t|will\s+not)\s+(?:holds?|have|has|store|stores|keeps?|see|sees|touch(?:es)?|custod(?:y|ies))\s+(?:your|users?'?|user's|the|any)\s+(?:private\s+|secret\s+)?(?:keys?|seed(?:\s+phrase)?s?)\b/i,
      /\bnon[\s-]?custodial\b/i,
      /\bself[\s-]?custod(?:y|ial)\b/i,
      /\b(?:no|sin)\s+custodia\b/i,
      /\bnunca\s+(?:custodia|tiene|toca|guarda)\s+(?:tus|sus|los)\s+fondos\b/i,
      /\b(?:no|nunca)\s+(?:guardamos|tenemos|vemos|custodiamos|guarda|tiene|ve)\s+(?:tus|sus|las)\s+claves\b/i
    ]
  },
  {
    // Regla 4: ni «al mes», ni «al año», ni «tú también».
    why: "proyecta resultados («al mes», «al año», «tú también»; regla 4)",
    patterns: [
      gain(`${FIG}\\s*(?:\\/|per|a|an|every|each)\\s*(?:month|mo|year|yr|annum)\\b`),
      gain(`${FIG}\\s*(?:per|every|each)\\s*(?:week|day)\\b`),
      gain(`${FIG}\\s*(?:al|por|cada)\\s+(?:mes|año|semana|día)\\b`),
      /\b(?:monthly|annual(?:i[sz]ed)?|yearly|weekly|daily)\s+(?:returns?|gains?|profits?|income|yield)\b/i,
      /\b(?:rentabilidad|ganancias?|beneficios?)\s+(?:mensual|anual|semanal|diari)[oaes]*\b/i,
      /\byou\s+(?:too|could|can|can\s+also|could\s+also|will)\s+(?:\w+\s+){0,2}?(?:make|earn|win|gain|catch|get|bank|do)\b/i,
      /\b(?:imagine|picture)\s+(?:doing|making|earning|catching|getting)\s+(?:this|that|it)\b/i,
      /\btú\s+también\b/i,
      /\b(?:podrías|puedes)\s+(?:ganar|sacar|hacer)\s+(?:esto|así|lo\s+mismo)\b/i
    ]
  },
  {
    why: "promesa de rentabilidad o de «sin riesgo»",
    patterns: [
      /\bguaranteed\s+(?:profits?|returns?|gains?|income|results?|money|wins?|yield)\b/i,
      /\bguarantee[sd]?\s+(?:profits?|returns?|gains?|income|results?)\b/i,
      /\b(?:profits?|returns?|gains?|income|results?)\s+(?:are\s+|is\s+)?guaranteed\b/i,
      /\brisk[\s-]?free\b/i,
      /\b(?:no|zero|without)\s+risk\b(?!\s+of\b)/i,
      /\b(?:easy|free)\s+money\b/i,
      /\bcan'?t\s+lose\b/i,
      /\bpassive\s+income\b/i,
      /\bsin\s+riesgo\b/i,
      /\bgarantizad[oa]s?\b/i,
      /\bdinero\s+f[aá]cil\b/i
    ]
  }
];

// Un texto de la IA que rompe los frenos. Lleva el texto para guardarlo en Errores: así su clave queda
// usada y la siguiente vuelta no vuelve a pagar a la IA por el mismo material.
export class BrakeError extends Error {
  constructor(text, problems) {
    super(`el texto rompe los frenos (${problems.join("; ")})`);
    this.text = text;
    this.problems = problems;
    this.note = `No se publica: ${problems.join("; ")}. Edítalo o bórralo.`;
  }
}

// Lo que la regla 4 pide además a un tweet de operaciones que prepara el bot (vacío si lo cumple): el enlace al
// historial público completo, la cifra diciendo si es bruta o neta y el aviso de riesgo de la plantilla aprobada.
// Los frenos de brakeProblems se miran aparte.
export function tradeTweetProblems(text, { historyUrl } = {}) {
  const t = String(text || "");
  const problems = [];
  const links = t.match(/https?:\/\/\S+/gi) || [];
  if (!historyUrl || !links.includes(historyUrl) || !Object.values(HISTORY_LINE).some(line => t.includes(line))) {
    problems.push("no enlaza el historial completo, con ganancias y pérdidas (regla 4)");
  }
  if (!/\b(?:gross|net|bruto|bruta|neto|neta)\b/i.test(t)) problems.push("no dice si la cifra es bruta o neta (regla 4)");
  if (!Object.values(RISK_NOTICE).some(notice => t.includes(notice))) problems.push("no lleva el aviso de riesgo de su plantilla (regla 4)");
  return problems;
}

// Devuelve la lista de frenos que rompe el texto (vacía si ninguno).
export function brakeProblems(text) {
  const t = String(text || "");
  // Los frenos leen lo que se dice, no las direcciones: el historial vive en /copy-trading y su enlace no invita a nada.
  const said = withoutUrls(t);
  const problems = RULES.filter(r => r.patterns.some(re => re.test(said))).map(r => r.why);
  const bare = withoutUrls(t).match(new RegExp(BARE_DOMAIN.source, "gi"));
  if (bare) problems.push(`dominio suelto: ${bare.map(d => d.trim()).join(", ")}`);
  return problems;
}

import { sql, sqlOne } from "@/lib/db";

export type DeskPage = {
  slug: string;
  hub: "academy" | "support";
  title: string;
  lead: string;
  body_html: string;
};

export const ACADEMY_SLUGS = ["gold", "signals", "risk", "sessions", "glossary", "faq"] as const;
export const SUPPORT_SLUGS = ["contact", "stars", "refund", "terms", "vip"] as const;

const FALLBACK: Record<string, DeskPage> = {
  gold: {
    slug: "gold",
    hub: "academy",
    title: "Gold trading basics",
    lead: "XAUUSD is the gold price in US dollars. This desk publishes research levels, not orders.",
    body_html: "<p>Gold often moves when the dollar, yields, or risk mood shift. A quiet Asian session can still jump at London or New York open.</p><details><summary>{e:gold} What the quote means</summary><p>The desk shows a mid price to 2 decimals, plus day high and day low. Spreads widen around news. Treat every quote as a live market print, not a promise of the next tick.</p></details><details><summary>{e:info} What this bot does</summary><p>It shares signal cards with entry, stop, and targets. You decide whether to act with your own broker. The desk never places trades for you.</p></details><p>{e:risk} Gold can move against you. This page is education, not financial advice.</p>",
  },
  signals: {
    slug: "signals",
    hub: "academy",
    title: "How to read our signals",
    lead: "Every signal card has a side, an entry zone, a stop, and up to three targets.",
    body_html: "<table bordered compact><tr><th>Field</th><th>How to read it</th></tr><tr><td>Side</td><td>BUY looks for a rise. SELL looks for a drop.</td></tr><tr><td>Entry</td><td>The zone where the idea is valid. Chasing far outside it changes the risk.</td></tr><tr><td>SL</td><td>Stop loss. If price trades through it, the idea is wrong and the loss is capped.</td></tr><tr><td>TP1 TP2 TP3</td><td>Take-profit steps. TP1 is the first scale-out. TP3 is the furthest target.</td></tr><tr><td>R:R</td><td>Reward versus risk. 1:2 means the planned reward is twice the planned risk.</td></tr></table><details><summary>{e:chart_up} Ambiguous candles</summary><p>If one candle touches both stop and target, the desk marks the outcome under review instead of guessing the order.</p></details><p>{e:risk} A clean card is still not a guarantee. This is education, not financial advice.</p>",
  },
  risk: {
    slug: "risk",
    hub: "academy",
    title: "Risk management",
    lead: "Protect the account first. A missed trade is cheaper than a trade with no stop.",
    body_html: "<details><summary>{e:shield} Size from the stop</summary><p>Decide how much of the account you can lose if SL hits, then size the position from that distance. Never widen a stop just to stay in a trade.</p></details><details><summary>{e:risk} One idea at a time</summary><p>Stacking several gold trades in the same direction multiplies the same risk. Count total exposure, not just one ticket.</p></details><details><summary>{e:info} After TP1</summary><p>Some plans move the stop toward entry after the first target. Follow the published plan on that signal. Do not change the plan mid-trade.</p></details><p>{e:risk} Only use money you can afford to lose. This is education, not financial advice.</p>",
  },
  sessions: {
    slug: "sessions",
    hub: "academy",
    title: "Sessions and news",
    lead: "Gold liquidity changes through the day. News can gap price through a stop.",
    body_html: "<table bordered compact><tr><th>Session</th><th>What usually happens</th></tr><tr><td>Asia</td><td>Often quieter. Ranges can form before London.</td></tr><tr><td>London</td><td>Liquidity rises. Breaks and retests are more common.</td></tr><tr><td>New York</td><td>US data and dollar flows can speed the move.</td></tr></table><details><summary>{e:calendar} High-impact news</summary><p>CPI, NFP, FOMC, and surprise headlines can jump gold. The calendar screen lists times in IST. Standing aside is a valid choice.</p></details><details><summary>{e:time} Weekend close</summary><p>Spot gold pauses over the weekend. The desk keeps the last real price and says the market is closed.</p></details><p>{e:risk} Session notes are context, not a trade call. This is education, not financial advice.</p>",
  },
  glossary: {
    slug: "glossary",
    hub: "academy",
    title: "Glossary",
    lead: "Short definitions for the words on every card.",
    body_html: "<table bordered striped compact><tr><th>Term</th><th>Meaning</th></tr><tr><td>XAUUSD</td><td>Gold priced in US dollars.</td></tr><tr><td>Pip</td><td>A small gold move. This desk uses 0.10 as one pip unless settings say otherwise.</td></tr><tr><td>Spread</td><td>The gap between bid and ask.</td></tr><tr><td>Entry zone</td><td>The price band where the signal idea is meant to start.</td></tr><tr><td>Stop loss</td><td>The invalidation price.</td></tr><tr><td>Take profit</td><td>A planned exit in favour of the trade.</td></tr><tr><td>R multiple</td><td>Profit or loss divided by the original risk.</td></tr><tr><td>Win rate</td><td>Wins divided by decided closes. Break-even and ambiguous results stay out.</td></tr></table><p>{e:risk} Definitions help you read the desk. They are not financial advice.</p>",
  },
  faq: {
    slug: "faq",
    hub: "academy",
    title: "Academy FAQ",
    lead: "Quick answers before you open a signal.",
    body_html: "<details><summary>{e:academy} Are signals financial advice?</summary><p>No. They are informational research records. You decide what to do with your own broker.</p></details><details><summary>{e:new_signal} Why is there no signal today?</summary><p>A setup appears only after it passes the quality gate and the owner publishes it. An empty board means nothing qualified.</p></details><details><summary>{e:stats} How is win rate counted?</summary><p>Only decided closed signals count. Ambiguous and break-even outcomes are listed separately.</p></details><details><summary>{e:vip} Do I need VIP to learn?</summary><p>Academy pages stay open. VIP adds membership features shown on the VIP hub.</p></details><p>{e:risk} Gold trading can lose money. This is education, not financial advice.</p>",
  },
  contact: {
    slug: "contact",
    hub: "support",
    title: "Contact support",
    lead: "Open a ticket in this chat. Include your Telegram id and a short description.",
    body_html: "<p>Tap Open ticket, then send the detail in this chat. The desk reads the ticket and replies here.</p><details><summary>{e:support} What to include</summary><p>Your Telegram id, the screen you were on, and what you expected. For payments, add the Stars receipt time in IST.</p></details><details><summary>{e:lock} Stay safe</summary><p>Never share passwords, login codes, or wallet seed phrases. The desk will not ask for them.</p></details>",
  },
  stars: {
    slug: "stars",
    hub: "support",
    title: "Stars payment help",
    lead: "VIP is paid with Telegram Stars inside this chat.",
    body_html: "<details><summary>{e:money} How to pay</summary><p>Open VIP, pick a plan, and confirm the Stars invoice. Membership starts only after Telegram reports a successful payment.</p></details><details><summary>{e:warning} Charged but VIP is off</summary><p>Wait a minute, then open VIP status. If it is still inactive, open a ticket with the payment time in IST.</p></details><details><summary>{e:info} Renewals</summary><p>A 30-day Stars plan renews in Telegram unless you cancel it there. Check VIP status for the expiry time in IST.</p></details>",
  },
  refund: {
    slug: "refund",
    hub: "support",
    title: "Refund policy",
    lead: "Telegram cannot refund a Stars purchase made in this bot. The owner reviews each request.",
    body_html: "<p>Use /paysupport or open a ticket. Include the payment time in IST and what went wrong.</p><details><summary>{e:money} When a refund may be approved</summary><p>Duplicate charges, a payment that never activated VIP, or another billing error the owner can verify.</p></details><details><summary>{e:risk} What is not a refund reason</summary><p>A losing signal, a missed entry, or a change of mind after VIP time has been used. Trading results are not a billing error.</p></details><p>Approved refunds are issued by the owner through Telegram Stars tools.</p>",
  },
  terms: {
    slug: "terms",
    hub: "support",
    title: "Terms",
    lead: "Using this bot means you understand the desk rules.",
    body_html: "<details><summary>{e:shield} Informational only</summary><p>Signals, cards, and academy pages are research notes. They are not personal financial advice and not a promise of profit.</p></details><details><summary>{e:vip} Membership</summary><p>VIP prices, length, and benefits are the ones shown on the plans screen at purchase. Access lasts for the paid period.</p></details><details><summary>{e:lock} Acceptable use</summary><p>Do not abuse the bot, scrape other members, or share paid channel access. The owner may restrict an account that breaks these rules.</p></details><p>Full terms text also appears on /terms when the owner has published it.</p>",
  },
  vip: {
    slug: "vip",
    hub: "support",
    title: "How VIP works",
    lead: "VIP is a paid membership. It does not change a signal outcome.",
    body_html: "<details><summary>{e:vip} After payment</summary><p>When Stars payment succeeds, VIP status turns on for the plan length. If a VIP channel is configured, the bot sends a personal invite.</p></details><details><summary>{e:time} Expiry</summary><p>When the paid period ends, VIP status turns off. Channel access is removed if a VIP channel is connected.</p></details><details><summary>{e:gift} What VIP is not</summary><p>VIP does not guarantee profit, change TP or SL, or replace your own risk decisions.</p></details><p>Open the VIP hub for plans, status, renew, and benefits.</p>",
  },
};

export function academyLessonSlug(lesson: string | undefined): string {
  const raw = (lesson ?? "gold").toLowerCase();
  if (raw === "1" || raw === "basics") return "gold";
  return (ACADEMY_SLUGS as readonly string[]).includes(raw) ? raw : "gold";
}

export function supportSlug(value: string | undefined): string {
  const raw = (value ?? "contact").toLowerCase();
  return (SUPPORT_SLUGS as readonly string[]).includes(raw) ? raw : "contact";
}

export async function loadDeskPage(hub: "academy" | "support", slug: string): Promise<DeskPage> {
  const row = await sqlOne<DeskPage>(
    "select slug, hub, title, lead, body_html from desk_pages where hub = $1 and slug = $2 and enabled = true",
    [hub, slug],
  ).catch(() => null);
  return row ?? FALLBACK[slug] ?? FALLBACK[hub === "academy" ? "gold" : "contact"];
}

export async function listDeskPages(hub: "academy" | "support"): Promise<DeskPage[]> {
  const rows = await sql<DeskPage>(
    "select slug, hub, title, lead, body_html from desk_pages where hub = $1 and enabled = true order by sort_order, slug",
    [hub],
  ).catch(() => []);
  if (rows.length) return rows;
  const slugs = hub === "academy" ? ACADEMY_SLUGS : SUPPORT_SLUGS;
  return slugs.map((slug) => FALLBACK[slug]);
}

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type VariantFile = {
  generated_at: string;
  count: number;
  variants: Array<{ situation: string; variant_id: string; body: string }>;
};

const SITUATIONS: Array<{ key: string; emoji: string; titles: string[]; leads: string[] }> = [
  {
    key: "academy",
    emoji: "academy",
    titles: ["Academy", "Gold school", "Read the desk", "Learn the levels", "Academy hub", "Start with gold", "Signal literacy", "Risk first", "Sessions and news", "Glossary and FAQ", "Desk lessons", "How this desk thinks"],
    leads: [
      "Short lessons on gold, signals, risk, sessions, glossary, and FAQ.",
      "Open a lesson. Back returns to this hub.",
      "Education only. Nothing here is financial advice.",
    ],
  },
  {
    key: "academy.gold",
    emoji: "gold",
    titles: ["Gold basics", "XAUUSD in plain words", "What gold is", "Gold desk primer", "Read gold first", "Spot gold notes", "Gold, clearly", "The gold quote", "Gold context", "Before the first card", "Gold literacy", "XAUUSD basics"],
    leads: ["XAUUSD is gold priced in dollars.", "The desk shares research levels, not orders.", "Gold can move against you."],
  },
  {
    key: "academy.signals",
    emoji: "new_signal",
    titles: ["Read a signal", "Entry, SL, TP", "How a card works", "Signal literacy", "Levels on the card", "TP1 to TP3", "R:R explained", "Read before you size", "Signal fields", "Card walkthrough", "Stops and targets", "How we publish levels"],
    leads: ["Every card has a side, entry, stop, and targets.", "R:R is reward versus risk.", "A clean card is still not a guarantee."],
  },
  {
    key: "academy.risk",
    emoji: "risk",
    titles: ["Risk management", "Protect the account", "Size from the stop", "Risk first", "Loss cap", "One idea at a time", "Stops stay honest", "Risk notes", "Account first", "Do not widen the stop", "Risk literacy", "Trade only what you can lose"],
    leads: ["A missed trade is cheaper than a trade with no stop.", "Size from the stop distance.", "Only use money you can afford to lose."],
  },
  {
    key: "academy.sessions",
    emoji: "calendar",
    titles: ["Sessions and news", "London and New York", "When gold moves", "Session clock", "News risk", "IST calendar", "Quiet Asia", "High-impact events", "Weekend close", "Session notes", "Read the clock", "News can gap gold"],
    leads: ["Liquidity changes through the day.", "High-impact news can gap price through a stop.", "Times on the desk are shown in IST."],
  },
  {
    key: "academy.glossary",
    emoji: "info",
    titles: ["Glossary", "Desk words", "Card vocabulary", "Plain definitions", "Terms on the card", "Pip and spread", "R multiple", "Win rate words", "Short glossary", "Read the labels", "Signal words", "Glossary hub"],
    leads: ["Short definitions for the words on every card.", "Win rate uses decided closes only.", "Definitions are not trade calls."],
  },
  {
    key: "academy.faq",
    emoji: "academy",
    titles: ["Academy FAQ", "Quick answers", "Before you open a card", "Common questions", "Desk FAQ", "Signal questions", "Win rate FAQ", "VIP and academy", "Empty board FAQ", "Learning FAQ", "Ask the academy", "FAQ notes"],
    leads: ["Signals are informational, not advice.", "An empty board means nothing qualified.", "Academy pages stay open."],
  },
  {
    key: "support",
    emoji: "support",
    titles: ["Support", "Help hub", "Desk support", "Contact and payments", "Support rooms", "Need a hand", "Payment help lives here", "Support, one topic", "Open a support page", "Help without noise", "Support hub", "We read tickets"],
    leads: ["Contact, Stars, refunds, terms, and how VIP works.", "Open a topic. Back returns here.", "Never share passwords or login codes."],
  },
  {
    key: "support.contact",
    emoji: "support",
    titles: ["Contact support", "Open a ticket", "Tell the desk", "Support ticket", "Write the detail", "Contact path", "Ticket help", "Reach support", "Send the facts", "Support contact", "Ticket notes", "How to contact"],
    leads: ["Include your Telegram id and a short description.", "Send the detail in this chat after you open a ticket.", "The desk never asks for passwords."],
  },
  {
    key: "support.stars",
    emoji: "money",
    titles: ["Stars payment help", "How to pay", "Stars invoice", "Payment help", "VIP checkout", "Stars notes", "Charged but waiting", "Renewal help", "Payment FAQ", "Stars support", "Invoice help", "Pay in Telegram"],
    leads: ["VIP is paid with Telegram Stars inside this chat.", "Membership starts after a successful payment.", "Add the payment time in IST if you open a ticket."],
  },
  {
    key: "support.refund",
    emoji: "money",
    titles: ["Refund policy", "Paysupport", "Refund review", "Billing help", "Refund notes", "Stars refunds", "When a refund fits", "Payment review", "Refund path", "Policy notes", "Owner review", "Refund FAQ"],
    leads: ["Telegram cannot refund a Stars purchase made in this bot.", "The owner reviews each request.", "A losing signal is not a billing error."],
  },
  {
    key: "support.terms",
    emoji: "shield",
    titles: ["Terms", "Desk rules", "Using the bot", "Terms notes", "Membership terms", "Acceptable use", "Read the terms", "Rules in brief", "Terms hub", "Desk terms", "Please read", "Terms summary"],
    leads: ["Signals are research notes, not personal advice.", "VIP lasts for the paid period.", "Full terms also appear on /terms."],
  },
  {
    key: "support.vip",
    emoji: "vip",
    titles: ["How VIP works", "VIP explained", "Membership path", "After you pay", "VIP access", "Expiry notes", "Invite and status", "VIP FAQ", "What VIP is not", "Membership help", "VIP support", "VIP in one page"],
    leads: ["VIP is a paid membership.", "It does not change a signal outcome.", "Open the VIP hub for plans and status."],
  },
];

const LAYOUTS = [
  (emoji: string, title: string, lead: string) =>
    `<h3>{e:${emoji}} ${title}</h3><p>${lead}</p><blockquote>{e:info} Open the notes below. Back and Home stay at the bottom.</blockquote><table bordered compact><tr><th>Field</th><th>Value</th></tr><tr><td>Desk</td><td>{html:page_lead}</td></tr><tr><td>Time</td><td>{ist_time}</td></tr></table><hr/><details><summary>{e:info} Full notes</summary><p>{html:page_body}</p></details><details><summary>{e:risk} Risk note</summary><p>Signals and lessons are informational, not financial advice. Gold can move against you.</p></details><footer>TELES FX V3 · {ist_time}</footer>`,
  (emoji: string, title: string, lead: string) =>
    `<h3>{e:${emoji}} ${title}</h3><blockquote>${lead}</blockquote><table bordered striped compact><tr><th>Item</th><th>Detail</th></tr><tr><td>Now</td><td>{html:page_lead}</td></tr><tr><td>Clock</td><td>{ist_time}</td></tr></table><hr/><details><summary>{e:info} Read the page</summary><p>{html:page_body}</p></details><footer>TELES FX V3 · {ist_time}</footer>`,
  (emoji: string, title: string, lead: string) =>
    `<h3>{e:${emoji}} ${title}</h3><p>${lead}</p><blockquote>{html:page_lead}</blockquote><table bordered compact><tr><th>Field</th><th>Value</th></tr><tr><td>Updated</td><td>{ist_time}</td></tr></table><hr/><details><summary>{e:academy} Lesson notes</summary><p>{html:page_body}</p></details><footer>TELES FX V3 · {ist_time}</footer>`,
];

function variantsFor(situation: (typeof SITUATIONS)[number]) {
  return situation.titles.map((title, index) => {
    const layout = LAYOUTS[index % LAYOUTS.length];
    const lead = situation.leads[index % situation.leads.length];
    return {
      situation: situation.key,
      variant_id: `r${String(index + 1).padStart(2, "0")}`,
      body: layout(situation.emoji, title, lead),
    };
  });
}

const filePath = path.join(process.cwd(), "content/copy/variants.en.json");
const file = JSON.parse(readFileSync(filePath, "utf8")) as VariantFile;
const keep = file.variants.filter((row) => !SITUATIONS.some((situation) => situation.key === row.situation));
const added = SITUATIONS.flatMap(variantsFor);
file.variants = [...keep, ...added];
file.count = file.variants.length;
writeFileSync(filePath, `${JSON.stringify(file, null, 2)}\n`);

function sqlEscape(value: string): string {
  return value.replaceAll("'", "''");
}

const pages = [
  ["gold", "academy", 1, "Gold trading basics", "XAUUSD is the gold price in US dollars. This desk publishes research levels, not orders.", "<p>Gold often moves when the dollar, yields, or risk mood shift. A quiet Asian session can still jump at London or New York open.</p><details><summary>{e:gold} What the quote means</summary><p>The desk shows a mid price to 2 decimals, plus day high and day low. Spreads widen around news. Treat every quote as a live market print, not a promise of the next tick.</p></details><details><summary>{e:info} What this bot does</summary><p>It shares signal cards with entry, stop, and targets. You decide whether to act with your own broker. The desk never places trades for you.</p></details><p>{e:risk} Gold can move against you. This page is education, not financial advice.</p>"],
  ["signals", "academy", 2, "How to read our signals", "Every signal card has a side, an entry zone, a stop, and up to three targets.", "<table bordered compact><tr><th>Field</th><th>How to read it</th></tr><tr><td>Side</td><td>BUY looks for a rise. SELL looks for a drop.</td></tr><tr><td>Entry</td><td>The zone where the idea is valid. Chasing far outside it changes the risk.</td></tr><tr><td>SL</td><td>Stop loss. If price trades through it, the idea is wrong and the loss is capped.</td></tr><tr><td>TP1 TP2 TP3</td><td>Take-profit steps. TP1 is the first scale-out. TP3 is the furthest target.</td></tr><tr><td>R:R</td><td>Reward versus risk. 1:2 means the planned reward is twice the planned risk.</td></tr></table><details><summary>{e:chart_up} Ambiguous candles</summary><p>If one candle touches both stop and target, the desk marks the outcome under review instead of guessing the order.</p></details><p>{e:risk} A clean card is still not a guarantee. This is education, not financial advice.</p>"],
  ["risk", "academy", 3, "Risk management", "Protect the account first. A missed trade is cheaper than a trade with no stop.", "<details><summary>{e:shield} Size from the stop</summary><p>Decide how much of the account you can lose if SL hits, then size the position from that distance. Never widen a stop just to stay in a trade.</p></details><details><summary>{e:risk} One idea at a time</summary><p>Stacking several gold trades in the same direction multiplies the same risk. Count total exposure, not just one ticket.</p></details><details><summary>{e:info} After TP1</summary><p>Some plans move the stop toward entry after the first target. Follow the published plan on that signal. Do not change the plan mid-trade.</p></details><p>{e:risk} Only use money you can afford to lose. This is education, not financial advice.</p>"],
  ["sessions", "academy", 4, "Sessions and news", "Gold liquidity changes through the day. News can gap price through a stop.", "<table bordered compact><tr><th>Session</th><th>What usually happens</th></tr><tr><td>Asia</td><td>Often quieter. Ranges can form before London.</td></tr><tr><td>London</td><td>Liquidity rises. Breaks and retests are more common.</td></tr><tr><td>New York</td><td>US data and dollar flows can speed the move.</td></tr></table><details><summary>{e:calendar} High-impact news</summary><p>CPI, NFP, FOMC, and surprise headlines can jump gold. The calendar screen lists times in IST. Standing aside is a valid choice.</p></details><details><summary>{e:time} Weekend close</summary><p>Spot gold pauses over the weekend. The desk keeps the last real price and says the market is closed.</p></details><p>{e:risk} Session notes are context, not a trade call. This is education, not financial advice.</p>"],
  ["glossary", "academy", 5, "Glossary", "Short definitions for the words on every card.", "<table bordered striped compact><tr><th>Term</th><th>Meaning</th></tr><tr><td>XAUUSD</td><td>Gold priced in US dollars.</td></tr><tr><td>Pip</td><td>A small gold move. This desk uses 0.10 as one pip unless settings say otherwise.</td></tr><tr><td>Spread</td><td>The gap between bid and ask.</td></tr><tr><td>Entry zone</td><td>The price band where the signal idea is meant to start.</td></tr><tr><td>Stop loss</td><td>The invalidation price.</td></tr><tr><td>Take profit</td><td>A planned exit in favour of the trade.</td></tr><tr><td>R multiple</td><td>Profit or loss divided by the original risk.</td></tr><tr><td>Win rate</td><td>Wins divided by decided closes. Break-even and ambiguous results stay out.</td></tr></table><p>{e:risk} Definitions help you read the desk. They are not financial advice.</p>"],
  ["faq", "academy", 6, "Academy FAQ", "Quick answers before you open a signal.", "<details><summary>{e:academy} Are signals financial advice?</summary><p>No. They are informational research records. You decide what to do with your own broker.</p></details><details><summary>{e:new_signal} Why is there no signal today?</summary><p>A setup appears only after it passes the quality gate and the owner publishes it. An empty board means nothing qualified.</p></details><details><summary>{e:stats} How is win rate counted?</summary><p>Only decided closed signals count. Ambiguous and break-even outcomes are listed separately.</p></details><details><summary>{e:vip} Do I need VIP to learn?</summary><p>Academy pages stay open. VIP adds membership features shown on the VIP hub.</p></details><p>{e:risk} Gold trading can lose money. This is education, not financial advice.</p>"],
  ["contact", "support", 1, "Contact support", "Open a ticket in this chat. Include your Telegram id and a short description.", "<p>Tap Open ticket, then send the detail in this chat. The desk reads the ticket and replies here.</p><details><summary>{e:support} What to include</summary><p>Your Telegram id, the screen you were on, and what you expected. For payments, add the Stars receipt time in IST.</p></details><details><summary>{e:lock} Stay safe</summary><p>Never share passwords, login codes, or wallet seed phrases. The desk will not ask for them.</p></details>"],
  ["stars", "support", 2, "Stars payment help", "VIP is paid with Telegram Stars inside this chat.", "<details><summary>{e:money} How to pay</summary><p>Open VIP, pick a plan, and confirm the Stars invoice. Membership starts only after Telegram reports a successful payment.</p></details><details><summary>{e:warning} Charged but VIP is off</summary><p>Wait a minute, then open VIP status. If it is still inactive, open a ticket with the payment time in IST.</p></details><details><summary>{e:info} Renewals</summary><p>A 30-day Stars plan renews in Telegram unless you cancel it there. Check VIP status for the expiry time in IST.</p></details>"],
  ["refund", "support", 3, "Refund policy", "Telegram cannot refund a Stars purchase made in this bot. The owner reviews each request.", "<p>Use /paysupport or open a ticket. Include the payment time in IST and what went wrong.</p><details><summary>{e:money} When a refund may be approved</summary><p>Duplicate charges, a payment that never activated VIP, or another billing error the owner can verify.</p></details><details><summary>{e:risk} What is not a refund reason</summary><p>A losing signal, a missed entry, or a change of mind after VIP time has been used. Trading results are not a billing error.</p></details><p>Approved refunds are issued by the owner through Telegram Stars tools.</p>"],
  ["terms", "support", 4, "Terms", "Using this bot means you understand the desk rules.", "<details><summary>{e:shield} Informational only</summary><p>Signals, cards, and academy pages are research notes. They are not personal financial advice and not a promise of profit.</p></details><details><summary>{e:vip} Membership</summary><p>VIP prices, length, and benefits are the ones shown on the plans screen at purchase. Access lasts for the paid period.</p></details><details><summary>{e:lock} Acceptable use</summary><p>Do not abuse the bot, scrape other members, or share paid channel access. The owner may restrict an account that breaks these rules.</p></details><p>Full terms text also appears on /terms when the owner has published it.</p>"],
  ["vip", "support", 5, "How VIP works", "VIP is a paid membership. It does not change a signal outcome.", "<details><summary>{e:vip} After payment</summary><p>When Stars payment succeeds, VIP status turns on for the plan length. If a VIP channel is configured, the bot sends a personal invite.</p></details><details><summary>{e:time} Expiry</summary><p>When the paid period ends, VIP status turns off. Channel access is removed if a VIP channel is connected.</p></details><details><summary>{e:gift} What VIP is not</summary><p>VIP does not guarantee profit, change TP or SL, or replace your own risk decisions.</p></details><p>Open the VIP hub for plans, status, renew, and benefits.</p>"],
] as const;

const templates = [
  ["signal_tp", "B", 1280, 720, "TP HIT", "characters_v4/aurel_win.png"],
  ["signal_sl", "A", 1280, 720, "SL HIT", "characters_v4/bram_loss.png"],
  ["signal_new", "C", 1280, 720, "NEW SIGNAL", "characters_v4/aurel_win.png"],
  ["live_price", "B", 1280, 720, "LIVE GOLD", "characters_v4/aurel_think.png"],
  ["performance", "A", 1280, 720, "PERFORMANCE", "characters_v4/bruno_win.png"],
  ["summary", "B", 1080, 1080, "YOUR CHECKPOINT", "characters_v4/aurel_vip.png"],
  ["vip_member", "A", 1080, 1080, "VIP MEMBER", "characters_v4/aurel_vip.png"],
  ["profile", "A", 1080, 1080, "MEMBER PROFILE", "characters_v4/aurel_think.png"],
  ["milestone", "B", 1080, 1080, "COMMUNITY MILESTONE", "characters_v4/bruno_win.png"],
  ["character", "C", 1080, 1350, "MAIN CHARACTER", "characters_v4/aurel_win.png"],
  ["leaderboard", "A", 1080, 1350, "LEADERBOARD", "characters_v4/kairo_proud.png"],
] as const;

const migration = `-- Academy and Support pages, v5 card templates, and rotating copy.
-- Owner-editable. No secrets.

create table if not exists desk_pages (
  hub text not null,
  slug text not null,
  title text not null,
  lead text not null,
  body_html text not null,
  sort_order integer not null default 0,
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (hub, slug)
);

alter table desk_pages enable row level security;

${pages.map((page) => `insert into desk_pages (slug, hub, sort_order, title, lead, body_html)
values ('${page[0]}', '${page[1]}', ${page[2]}, '${sqlEscape(page[3])}', '${sqlEscape(page[4])}', '${sqlEscape(page[5])}')
on conflict (hub, slug) do update set title = excluded.title, lead = excluded.lead, body_html = excluded.body_html, sort_order = excluded.sort_order, enabled = true, updated_at = now();`).join("\n\n")}

${templates.map(([kind, variant, width, height, eyebrow, art]) => `insert into card_templates (kind, template, updated_at)
values ('${kind}', '{"kind":"${kind}","id":"${kind}","variant":"${variant}","width":${width},"height":${height},"art":"${art}","copy":{"eyebrow":"${eyebrow}"}}'::jsonb, now())
on conflict (kind) do update set template = excluded.template, updated_at = now();`).join("\n\n")}

${added.map((row) => `insert into copy_variants (situation, variant_id, body, enabled, updated_at)
values ('${row.situation}', '${row.variant_id}', '${sqlEscape(row.body)}', true, now())
on conflict (situation, variant_id) do update set body = excluded.body, enabled = true, updated_at = now();`).join("\n")}

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'teles_fx_app') then
    execute 'grant select, insert, update, delete on desk_pages to teles_fx_app';
  end if;
end $$;
`;

writeFileSync(path.join(process.cwd(), "supabase/migrations/20261229009300_academy_support_cards.sql"), migration);
console.log(`variants ${file.count}, added ${added.length}`);

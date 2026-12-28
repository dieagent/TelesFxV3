-- Owner-editable card theme and templates. Seed values are defaults, not runtime hardcodes.

create table if not exists card_theme (
  id integer primary key default 1 check (id = 1),
  theme jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists card_templates (
  kind text primary key,
  template jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists card_template_drafts (
  kind text primary key,
  template jsonb not null,
  theme jsonb,
  updated_by bigint,
  updated_at timestamptz not null default now()
);

create table if not exists card_edit_sessions (
  telegram_user_id bigint primary key,
  kind text not null,
  awaiting_path text,
  updated_at timestamptz not null default now()
);

insert into card_theme (id, theme) values (1, '{
  "background": "#07090d",
  "gradientFrom": "#163024",
  "glass": "rgba(18,24,32,0.92)",
  "line": "rgba(255,255,255,0.08)",
  "text": "#ffffff",
  "muted": "#8ea0b3",
  "accent": "#e7c27a",
  "positive": "#3dff9a",
  "negative": "#ff5d73",
  "highlight": "#7c5cff",
  "fontFamily": "Inter",
  "logoText": "TELES FX",
  "logoUrl": ""
}'::jsonb)
on conflict (id) do nothing;

insert into card_templates (kind, template) values
('price', '{"kind":"price","layout":"chart","width":1080,"height":720,"fields":["symbol","mid","changeLabel","bid","ask","source","timestamp"],"copy":{"title":"Gold","unavailable":"unavailable","liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data"},"emoji":{"title":""}}'::jsonb),
('profile', '{"kind":"profile","layout":"stats","width":900,"height":1100,"fields":["badge","level","name","strength","referralRank","referrals","lessons"],"copy":{"title":"Member desk card","levelPrefix":"LVL","unavailable":"unavailable","liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data","strength":"STRENGTH","referralRank":"REFERRAL RANK","referrals":"VERIFIED JOINS","lessons":"LESSONS READ"},"emoji":{}}'::jsonb),
('recap', '{"kind":"recap","layout":"stats","width":900,"height":1200,"fields":["title","alerts","lessons","referrals","decidedSignals","wins","streak","note"],"copy":{"eyebrow":"YOUR DESK","unavailable":"n/a","liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data","alerts":"ALERTS","lessons":"LESSONS","referrals":"REFERRALS","decidedSignals":"DECIDED SIGNALS","wins":"WINS","streak":"STREAK"},"emoji":{}}'::jsonb),
('calendar', '{"kind":"calendar","layout":"calendar","width":900,"height":1180,"fields":["monthLabel","session","events"],"copy":{"sessionPrefix":"Session now","empty":"No calendar rows available.","liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data","weekdays":"MON,TUE,WED,THU,FRI,SAT,SUN"},"emoji":{}}'::jsonb),
('announcement', '{"kind":"announcement","layout":"hero","width":1080,"height":720,"fields":["eyebrow","headline","detail"],"copy":{"liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data","unavailable":"unavailable"},"emoji":{}}'::jsonb),
('performance', '{"kind":"performance","layout":"chart","width":1080,"height":760,"fields":["period","headline","changeLabel","note"],"copy":{"title":"Stored mid","unavailable":"unavailable","liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data"},"emoji":{}}'::jsonb),
('leaderboard', '{"kind":"leaderboard","layout":"list","width":900,"height":1100,"fields":["title","rows","note"],"copy":{"empty":"No verified leaderboard rows yet.","liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data"},"emoji":{}}'::jsonb),
('commission', '{"kind":"commission","layout":"hero","width":1080,"height":720,"fields":["amountLabel","caption","note"],"copy":{"liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data","unavailable":"unavailable"},"emoji":{}}'::jsonb),
('loyalty', '{"kind":"loyalty","layout":"stats","width":900,"height":980,"fields":["name","status","level","referrals"],"copy":{"levelSuffix":"lvl","referrals":"Verified referrals","mark":"FX","liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data"},"emoji":{}}'::jsonb),
('owner', '{"kind":"owner","layout":"stats","width":1080,"height":760,"fields":["users","signals","quotes","killSwitch","lastHealth"],"copy":{"title":"Owner desk","users":"USERS","signals":"SIGNALS","quotes":"STORED QUOTES","killSwitch":"KILL SWITCH","liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data"},"emoji":{}}'::jsonb),
('result', '{"kind":"result","layout":"result","width":1080,"height":720,"fields":["timestamp","outcome","symbol","direction","signalId","moveLabel","entry","exit"],"copy":{"entry":"ENTRY","exit":"EXIT / MARK","closed":"Market record","empty":"No closed result","liveBadge":"LIVE DESK","sampleBanner":"SAMPLE PREVIEW — not live data","unavailable":"unavailable"},"emoji":{}}'::jsonb)
on conflict (kind) do nothing;

alter table card_theme enable row level security;
alter table card_templates enable row level security;
alter table card_template_drafts enable row level security;
alter table card_edit_sessions enable row level security;

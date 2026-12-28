create table if not exists private_chat_topics (
  user_id bigint not null references users(id),
  name text not null,
  thread_id bigint not null,
  created_at timestamptz not null default now(),
  primary key (user_id, name)
);

alter table private_chat_topics enable row level security;

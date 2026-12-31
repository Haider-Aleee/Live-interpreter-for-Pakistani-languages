-- 0001_init: meetings, participants, glossary, segments, flags (BUILD_PROMPT §7).
-- Rollback: supabase/rollback/0001_init.down.sql
--
-- Access model:
--   * Row-level security is on for every table.
--   * A signed-in host may READ only their own meetings and the rows that belong to them.
--   * Guests have no direct access at all.
--   * Every write goes through server routes, which check permission first and then
--     use the secret key (service_role).
--   * Deleting a meeting hard-deletes everything attached to it (on delete cascade);
--     see docs/decisions/0004-meetings.md.

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users(id) on delete cascade,
  join_code text not null unique,
  title text not null check (char_length(title) between 1 and 120),
  mode text not null check (mode in ('online', 'room')),
  status text not null default 'open' check (status in ('open', 'ended')),
  is_transcript_saved boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  last_active_at timestamptz,
  ended_at timestamptz
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  lang text not null check (lang in ('ur', 'pa', 'en')),
  is_host boolean not null default false,
  consented_at timestamptz not null,
  joined_at timestamptz not null default now()
);

create table public.glossary_terms (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  source text not null check (char_length(source) between 1 and 80),
  target text not null check (char_length(target) between 1 and 80),
  position smallint not null default 0 check (position between 0 and 49)
);

create table public.segments (
  id uuid primary key,
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  participant_id uuid references public.participants(id) on delete set null,
  source_lang text not null check (source_lang in ('ur', 'pa', 'en')),
  target_lang text not null check (target_lang in ('ur', 'pa', 'en')),
  source_text text,
  target_text text,
  first_audio_ms integer check (first_audio_ms >= 0),
  engine text not null,
  spoken_at timestamptz not null
);

create table public.flags (
  id uuid primary key default gen_random_uuid(),
  segment_id uuid not null references public.segments(id) on delete cascade,
  participant_id uuid references public.participants(id) on delete set null,
  reason text not null check (reason in ('meaning', 'missing', 'name', 'audio')),
  correction text check (char_length(correction) <= 500),
  created_at timestamptz not null default now(),
  unique (segment_id, participant_id)
);

create index meetings_host_created_idx on public.meetings (host_id, created_at desc);
create index participants_meeting_idx on public.participants (meeting_id);
create index glossary_terms_meeting_idx on public.glossary_terms (meeting_id, position);
create index segments_meeting_spoken_idx on public.segments (meeting_id, spoken_at);
create index segments_participant_idx on public.segments (participant_id);
create index flags_participant_idx on public.flags (participant_id);

-- Sensitivity labels.
comment on column public.participants.display_name is
  'PII: name a participant typed when joining. Never logged or sent to Sentry.';
comment on column public.segments.source_text is
  'SENSITIVE: transcript of speech. Empty unless the meeting saves transcripts. Never logged.';
comment on column public.segments.target_text is
  'SENSITIVE: translated transcript. Empty unless the meeting saves transcripts. Never logged.';
comment on column public.flags.correction is
  'SENSITIVE: free text from a listener. Never logged.';
comment on column public.glossary_terms.source is
  'CONFIDENTIAL: host-supplied glossary term. Never logged.';
comment on column public.glossary_terms.target is
  'CONFIDENTIAL: host-supplied glossary term. Never logged.';

-- Row-level security.
alter table public.meetings enable row level security;
alter table public.participants enable row level security;
alter table public.glossary_terms enable row level security;
alter table public.segments enable row level security;
alter table public.flags enable row level security;

create policy "hosts read own meetings" on public.meetings
  for select to authenticated
  using ((select auth.uid()) = host_id);

create policy "hosts read own participants" on public.participants
  for select to authenticated
  using (exists (
    select 1 from public.meetings m
    where m.id = participants.meeting_id and m.host_id = (select auth.uid())
  ));

create policy "hosts read own glossary" on public.glossary_terms
  for select to authenticated
  using (exists (
    select 1 from public.meetings m
    where m.id = glossary_terms.meeting_id and m.host_id = (select auth.uid())
  ));

create policy "hosts read own segments" on public.segments
  for select to authenticated
  using (exists (
    select 1 from public.meetings m
    where m.id = segments.meeting_id and m.host_id = (select auth.uid())
  ));

create policy "hosts read own flags" on public.flags
  for select to authenticated
  using (exists (
    select 1 from public.segments s
    join public.meetings m on m.id = s.meeting_id
    where s.id = flags.segment_id and m.host_id = (select auth.uid())
  ));

-- Table privileges. New public tables are not exposed to the Data API by default
-- (Supabase, enforced from 2026-10-30), so grant exactly what the model above needs.
revoke all on public.meetings, public.participants, public.glossary_terms,
  public.segments, public.flags from anon, authenticated;
grant select on public.meetings, public.participants, public.glossary_terms,
  public.segments, public.flags to authenticated;
grant select, insert, update, delete on public.meetings, public.participants,
  public.glossary_terms, public.segments, public.flags to service_role;

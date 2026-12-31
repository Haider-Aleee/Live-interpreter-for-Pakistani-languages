-- Rollback for supabase/migrations/0001_init.sql.
-- Destroys all meeting data. Run only on a test project, or after an export.

drop table if exists public.flags;
drop table if exists public.segments;
drop table if exists public.glossary_terms;
drop table if exists public.participants;
drop table if exists public.meetings;

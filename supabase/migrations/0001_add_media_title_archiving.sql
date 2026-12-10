-- Project Epsilon: support soft-archiving catalog titles.
-- Review and apply through the Supabase migration workflow.

ALTER TABLE public.media_titles
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS media_titles_active_idx
  ON public.media_titles (media_type, title)
  WHERE archived_at IS NULL;

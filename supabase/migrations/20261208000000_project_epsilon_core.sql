BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

REVOKE CREATE
ON SCHEMA public
FROM PUBLIC, anon, authenticated, service_role;

GRANT USAGE
ON SCHEMA public
TO anon, authenticated, service_role;


/* ============================================================================
   TABLES
   ============================================================================ */

CREATE TABLE public.media_titles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  media_type TEXT NOT NULL
    CHECK (media_type IN ('anime', 'manga')),

  title TEXT NOT NULL,
  title_native TEXT,
  description TEXT,
  cover_image_url TEXT,
  banner_image_url TEXT,

  total_episodes INTEGER,
  total_chapters INTEGER,

  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  archived_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (id, media_type),

  CHECK (total_episodes IS NULL OR total_episodes >= 0),
  CHECK (total_chapters IS NULL OR total_chapters >= 0),

  CHECK (
    (media_type = 'anime' AND total_chapters IS NULL)
    OR
    (media_type = 'manga' AND total_episodes IS NULL)
  )
);

CREATE TABLE public.media_title_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  title_id UUID NOT NULL
    REFERENCES public.media_titles(id)
    ON UPDATE RESTRICT
    ON DELETE CASCADE,

  provider TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  provider_url TEXT,
  raw_data JSONB NOT NULL DEFAULT '{}'::jsonb,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (provider, provider_id),

  CHECK (length(trim(provider)) > 0),
  CHECK (length(trim(provider_id)) > 0)
);

CREATE TABLE public.media_title_names (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  title_id UUID NOT NULL
    REFERENCES public.media_titles(id)
    ON UPDATE RESTRICT
    ON DELETE CASCADE,

  name TEXT NOT NULL,
  language TEXT,

  name_type TEXT NOT NULL
    CHECK (
      name_type IN (
        'native',
        'english',
        'romanized',
        'alternative'
      )
    ),

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CHECK (length(trim(name)) > 0),
  CHECK (language IS NULL OR length(trim(language)) > 0)
);

CREATE TABLE public.anime_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  user_id UUID NOT NULL
    REFERENCES auth.users(id)
    ON UPDATE RESTRICT
    ON DELETE CASCADE,

  title_id UUID NOT NULL,

  media_type TEXT NOT NULL DEFAULT 'anime'
    CHECK (media_type = 'anime'),

  status TEXT NOT NULL
    CHECK (
      status IN (
        'Watching',
        'Completed',
        'On Hold',
        'Dropped',
        'Plan to Watch'
      )
    ),

  episodes_watched INTEGER NOT NULL DEFAULT 0
    CHECK (episodes_watched >= 0),

  rating NUMERIC(3,1)
    CHECK (rating IS NULL OR rating BETWEEN 0 AND 10),

  is_favorite BOOLEAN NOT NULL DEFAULT false,

  started_at DATE,
  completed_at DATE,
  notes TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (user_id, title_id),
  UNIQUE (id, user_id),

  FOREIGN KEY (title_id, media_type)
    REFERENCES public.media_titles(id, media_type)
    ON UPDATE RESTRICT
    ON DELETE RESTRICT,

  CHECK (
    completed_at IS NULL
    OR started_at IS NULL
    OR completed_at >= started_at
  )
);

CREATE TABLE public.manga_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  user_id UUID NOT NULL
    REFERENCES auth.users(id)
    ON UPDATE RESTRICT
    ON DELETE CASCADE,

  title_id UUID NOT NULL,

  media_type TEXT NOT NULL DEFAULT 'manga'
    CHECK (media_type = 'manga'),

  status TEXT NOT NULL
    CHECK (
      status IN (
        'Reading',
        'Completed',
        'On Hold',
        'Dropped',
        'Plan to Read'
      )
    ),

  chapters_read INTEGER NOT NULL DEFAULT 0
    CHECK (chapters_read >= 0),

  rating NUMERIC(3,1)
    CHECK (rating IS NULL OR rating BETWEEN 0 AND 10),

  is_favorite BOOLEAN NOT NULL DEFAULT false,

  started_at DATE,
  completed_at DATE,
  notes TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (user_id, title_id),
  UNIQUE (id, user_id),

  FOREIGN KEY (title_id, media_type)
    REFERENCES public.media_titles(id, media_type)
    ON UPDATE RESTRICT
    ON DELETE RESTRICT,

  CHECK (
    completed_at IS NULL
    OR started_at IS NULL
    OR completed_at >= started_at
  )
);

CREATE TABLE public.anime_progress_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  library_id UUID NOT NULL,

  user_id UUID NOT NULL
    REFERENCES auth.users(id)
    ON UPDATE RESTRICT
    ON DELETE CASCADE,

  status TEXT NOT NULL
    CHECK (
      status IN (
        'Watching',
        'Completed',
        'On Hold',
        'Dropped',
        'Plan to Watch'
      )
    ),

  episodes_watched INTEGER NOT NULL
    CHECK (episodes_watched >= 0),

  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  FOREIGN KEY (library_id, user_id)
    REFERENCES public.anime_library(id, user_id)
    ON UPDATE RESTRICT
    ON DELETE CASCADE
);

CREATE TABLE public.manga_progress_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  library_id UUID NOT NULL,

  user_id UUID NOT NULL
    REFERENCES auth.users(id)
    ON UPDATE RESTRICT
    ON DELETE CASCADE,

  status TEXT NOT NULL
    CHECK (
      status IN (
        'Reading',
        'Completed',
        'On Hold',
        'Dropped',
        'Plan to Read'
      )
    ),

  chapters_read INTEGER NOT NULL
    CHECK (chapters_read >= 0),

  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  FOREIGN KEY (library_id, user_id)
    REFERENCES public.manga_library(id, user_id)
    ON UPDATE RESTRICT
    ON DELETE CASCADE
);

CREATE TABLE public.collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  user_id UUID NOT NULL
    REFERENCES auth.users(id)
    ON UPDATE RESTRICT
    ON DELETE CASCADE,

  name TEXT NOT NULL,
  description TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CHECK (length(trim(name)) > 0)
);

CREATE TABLE public.collection_items (
  collection_id UUID NOT NULL
    REFERENCES public.collections(id)
    ON UPDATE RESTRICT
    ON DELETE CASCADE,

  title_id UUID NOT NULL
    REFERENCES public.media_titles(id)
    ON UPDATE RESTRICT
    ON DELETE RESTRICT,

  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  PRIMARY KEY (collection_id, title_id)
);


/* ============================================================================
   INDEXES
   ============================================================================ */

CREATE INDEX media_titles_type_idx
ON public.media_titles (media_type);

CREATE INDEX media_titles_title_idx
ON public.media_titles (title);

CREATE INDEX media_titles_active_idx
ON public.media_titles (media_type, title)
WHERE archived_at IS NULL;

CREATE INDEX media_title_sources_title_idx
ON public.media_title_sources (title_id);

CREATE UNIQUE INDEX media_title_names_unique_name_idx
ON public.media_title_names (
  lower(name),
  lower(coalesce(language, '')),
  name_type,
  title_id
);

CREATE INDEX media_title_names_title_idx
ON public.media_title_names (title_id);

CREATE UNIQUE INDEX collections_user_name_unique
ON public.collections (user_id, lower(name));

CREATE INDEX anime_library_user_status_idx
ON public.anime_library (user_id, status);

CREATE INDEX anime_library_user_updated_idx
ON public.anime_library (user_id, updated_at DESC);

CREATE INDEX anime_library_favorites_idx
ON public.anime_library (user_id)
WHERE is_favorite = true;

CREATE INDEX anime_library_title_idx
ON public.anime_library (title_id);

CREATE INDEX manga_library_user_status_idx
ON public.manga_library (user_id, status);

CREATE INDEX manga_library_user_updated_idx
ON public.manga_library (user_id, updated_at DESC);

CREATE INDEX manga_library_favorites_idx
ON public.manga_library (user_id)
WHERE is_favorite = true;

CREATE INDEX manga_library_title_idx
ON public.manga_library (title_id);

CREATE INDEX anime_history_library_user_idx
ON public.anime_progress_history (library_id, user_id);

CREATE INDEX anime_history_library_recorded_idx
ON public.anime_progress_history (library_id, recorded_at DESC);

CREATE INDEX anime_history_user_recorded_idx
ON public.anime_progress_history (user_id, recorded_at DESC);

CREATE INDEX manga_history_library_user_idx
ON public.manga_progress_history (library_id, user_id);

CREATE INDEX manga_history_library_recorded_idx
ON public.manga_progress_history (library_id, recorded_at DESC);

CREATE INDEX manga_history_user_recorded_idx
ON public.manga_progress_history (user_id, recorded_at DESC);

CREATE INDEX collection_items_title_idx
ON public.collection_items (title_id);


/* ============================================================================
   INTERNAL FUNCTIONS
   ============================================================================ */

CREATE FUNCTION public.epsilon_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = pg_catalog.now();
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.epsilon_prevent_anime_identity_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.title_id IS DISTINCT FROM OLD.title_id
     OR NEW.media_type IS DISTINCT FROM OLD.media_type
  THEN
    RAISE EXCEPTION
      'Anime library identity columns cannot be changed';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.epsilon_prevent_manga_identity_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.title_id IS DISTINCT FROM OLD.title_id
     OR NEW.media_type IS DISTINCT FROM OLD.media_type
  THEN
    RAISE EXCEPTION
      'Manga library identity columns cannot be changed';
  END IF;

  RETURN NEW;
END;
$$;


/* ============================================================================
   DEFENSE-IN-DEPTH VALIDATION TRIGGERS
   ============================================================================ */

CREATE FUNCTION public.epsilon_validate_anime_library_progress()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_total INTEGER;
BEGIN
  SELECT mt.total_episodes
  INTO v_total
  FROM public.media_titles mt
  WHERE mt.id = NEW.title_id
    AND mt.media_type = 'anime'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'Referenced title does not exist or is not an anime title';
  END IF;

  IF NEW.episodes_watched IS NULL
     OR NEW.episodes_watched < 0
  THEN
    RAISE EXCEPTION
      'Anime episode progress must be non-negative';
  END IF;

  IF v_total IS NOT NULL
     AND NEW.episodes_watched > v_total
  THEN
    RAISE EXCEPTION
      'Anime episode progress exceeds the known total';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.epsilon_validate_manga_library_progress()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_total INTEGER;
BEGIN
  SELECT mt.total_chapters
  INTO v_total
  FROM public.media_titles mt
  WHERE mt.id = NEW.title_id
    AND mt.media_type = 'manga'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'Referenced title does not exist or is not a manga title';
  END IF;

  IF NEW.chapters_read IS NULL
     OR NEW.chapters_read < 0
  THEN
    RAISE EXCEPTION
      'Manga chapter progress must be non-negative';
  END IF;

  IF v_total IS NOT NULL
     AND NEW.chapters_read > v_total
  THEN
    RAISE EXCEPTION
      'Manga chapter progress exceeds the known total';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.epsilon_validate_anime_total_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.total_episodes IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM public.anime_library al
       WHERE al.title_id = NEW.id
         AND al.episodes_watched > NEW.total_episodes
     )
  THEN
    RAISE EXCEPTION
      'Anime total cannot be lowered below current user progress';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.epsilon_validate_manga_total_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.total_chapters IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM public.manga_library ml
       WHERE ml.title_id = NEW.id
         AND ml.chapters_read > NEW.total_chapters
     )
  THEN
    RAISE EXCEPTION
      'Manga total cannot be lowered below current user progress';
  END IF;

  RETURN NEW;
END;
$$;


/* ============================================================================
   HISTORY FUNCTIONS
   ============================================================================ */

CREATE FUNCTION public.epsilon_record_anime_initial_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.anime_progress_history (
    library_id,
    user_id,
    status,
    episodes_watched
  )
  VALUES (
    NEW.id,
    NEW.user_id,
    NEW.status,
    NEW.episodes_watched
  );

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.epsilon_record_anime_changed_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status
     OR OLD.episodes_watched IS DISTINCT FROM NEW.episodes_watched
  THEN
    INSERT INTO public.anime_progress_history (
      library_id,
      user_id,
      status,
      episodes_watched
    )
    VALUES (
      NEW.id,
      NEW.user_id,
      NEW.status,
      NEW.episodes_watched
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.epsilon_record_manga_initial_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.manga_progress_history (
    library_id,
    user_id,
    status,
    chapters_read
  )
  VALUES (
    NEW.id,
    NEW.user_id,
    NEW.status,
    NEW.chapters_read
  );

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.epsilon_record_manga_changed_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status
     OR OLD.chapters_read IS DISTINCT FROM NEW.chapters_read
  THEN
    INSERT INTO public.manga_progress_history (
      library_id,
      user_id,
      status,
      chapters_read
    )
    VALUES (
      NEW.id,
      NEW.user_id,
      NEW.status,
      NEW.chapters_read
    );
  END IF;

  RETURN NEW;
END;
$$;


/* ============================================================================
   TRIGGERS
   ============================================================================ */

CREATE TRIGGER media_titles_updated_at_trigger
BEFORE UPDATE ON public.media_titles
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_set_updated_at();

CREATE TRIGGER media_title_sources_updated_at_trigger
BEFORE UPDATE ON public.media_title_sources
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_set_updated_at();

CREATE TRIGGER anime_library_updated_at_trigger
BEFORE UPDATE ON public.anime_library
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_set_updated_at();

CREATE TRIGGER manga_library_updated_at_trigger
BEFORE UPDATE ON public.manga_library
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_set_updated_at();

CREATE TRIGGER collections_updated_at_trigger
BEFORE UPDATE ON public.collections
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_set_updated_at();

CREATE TRIGGER prevent_anime_identity_change_trigger
BEFORE UPDATE OF user_id, title_id, media_type
ON public.anime_library
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_prevent_anime_identity_change();

CREATE TRIGGER prevent_manga_identity_change_trigger
BEFORE UPDATE OF user_id, title_id, media_type
ON public.manga_library
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_prevent_manga_identity_change();

CREATE TRIGGER validate_anime_library_progress_trigger
BEFORE INSERT OR UPDATE OF title_id, episodes_watched
ON public.anime_library
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_validate_anime_library_progress();

CREATE TRIGGER validate_manga_library_progress_trigger
BEFORE INSERT OR UPDATE OF title_id, chapters_read
ON public.manga_library
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_validate_manga_library_progress();

CREATE TRIGGER validate_anime_total_change_trigger
BEFORE UPDATE OF total_episodes
ON public.media_titles
FOR EACH ROW
WHEN (NEW.media_type = 'anime')
EXECUTE FUNCTION public.epsilon_validate_anime_total_change();

CREATE TRIGGER validate_manga_total_change_trigger
BEFORE UPDATE OF total_chapters
ON public.media_titles
FOR EACH ROW
WHEN (NEW.media_type = 'manga')
EXECUTE FUNCTION public.epsilon_validate_manga_total_change();

CREATE TRIGGER anime_initial_snapshot_trigger
AFTER INSERT ON public.anime_library
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_record_anime_initial_snapshot();

CREATE TRIGGER anime_changed_snapshot_trigger
AFTER UPDATE OF status, episodes_watched
ON public.anime_library
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_record_anime_changed_snapshot();

CREATE TRIGGER manga_initial_snapshot_trigger
AFTER INSERT ON public.manga_library
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_record_manga_initial_snapshot();

CREATE TRIGGER manga_changed_snapshot_trigger
AFTER UPDATE OF status, chapters_read
ON public.manga_library
FOR EACH ROW
EXECUTE FUNCTION public.epsilon_record_manga_changed_snapshot();

/* ============================================================================
   RLS
   ============================================================================ */

ALTER TABLE public.media_titles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_title_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_title_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anime_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manga_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anime_progress_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manga_progress_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.media_titles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.media_title_sources NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.media_title_names NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anime_library NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.manga_library NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anime_progress_history NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.manga_progress_history NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.collections NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.collection_items NO FORCE ROW LEVEL SECURITY;

CREATE POLICY media_titles_active_select
ON public.media_titles
FOR SELECT
TO anon, authenticated
USING (archived_at IS NULL);

CREATE POLICY media_titles_owned_archived_select
ON public.media_titles
FOR SELECT
TO authenticated
USING (
  archived_at IS NOT NULL
  AND (
    EXISTS (
      SELECT 1
      FROM public.anime_library al
      WHERE al.title_id = media_titles.id
        AND al.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.manga_library ml
      WHERE ml.title_id = media_titles.id
        AND ml.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.collection_items ci
      JOIN public.collections c
        ON c.id = ci.collection_id
      WHERE ci.title_id = media_titles.id
        AND c.user_id = auth.uid()
    )
  )
);

CREATE POLICY media_title_sources_select
ON public.media_title_sources
FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.media_titles mt
    WHERE mt.id = media_title_sources.title_id
      AND mt.archived_at IS NULL
  )
  OR (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.media_titles mt
      WHERE mt.id = media_title_sources.title_id
        AND mt.archived_at IS NOT NULL
        AND (
          EXISTS (
            SELECT 1
            FROM public.anime_library al
            WHERE al.title_id = mt.id
              AND al.user_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1
            FROM public.manga_library ml
            WHERE ml.title_id = mt.id
              AND ml.user_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1
            FROM public.collection_items ci
            JOIN public.collections c
              ON c.id = ci.collection_id
            WHERE ci.title_id = mt.id
              AND c.user_id = auth.uid()
          )
        )
    )
  )
);

CREATE POLICY media_title_names_select
ON public.media_title_names
FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.media_titles mt
    WHERE mt.id = media_title_names.title_id
      AND mt.archived_at IS NULL
  )
  OR (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.media_titles mt
      WHERE mt.id = media_title_names.title_id
        AND mt.archived_at IS NOT NULL
        AND (
          EXISTS (
            SELECT 1
            FROM public.anime_library al
            WHERE al.title_id = mt.id
              AND al.user_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1
            FROM public.manga_library ml
            WHERE ml.title_id = mt.id
              AND ml.user_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1
            FROM public.collection_items ci
            JOIN public.collections c
              ON c.id = ci.collection_id
            WHERE ci.title_id = mt.id
              AND c.user_id = auth.uid()
          )
        )
    )
  )
);

CREATE POLICY anime_library_select
ON public.anime_library
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY manga_library_select
ON public.manga_library
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY anime_history_select
ON public.anime_progress_history
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY manga_history_select
ON public.manga_progress_history
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY collections_select
ON public.collections
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY collections_insert
ON public.collections
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY collections_update
ON public.collections
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY collections_delete
ON public.collections
FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY collection_items_select
ON public.collection_items
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.collections c
    WHERE c.id = collection_items.collection_id
      AND c.user_id = auth.uid()
  )
);

CREATE POLICY collection_items_insert
ON public.collection_items
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.collections c
    WHERE c.id = collection_items.collection_id
      AND c.user_id = auth.uid()
  )
);

CREATE POLICY collection_items_update
ON public.collection_items
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.collections c
    WHERE c.id = collection_items.collection_id
      AND c.user_id = auth.uid()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.collections c
    WHERE c.id = collection_items.collection_id
      AND c.user_id = auth.uid()
  )
);

CREATE POLICY collection_items_delete
ON public.collection_items
FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.collections c
    WHERE c.id = collection_items.collection_id
      AND c.user_id = auth.uid()
  )
);


/* ============================================================================
   AUTHORITATIVE TABLE PRIVILEGES
   ============================================================================ */

REVOKE ALL ON TABLE
  public.media_titles,
  public.media_title_sources,
  public.media_title_names,
  public.anime_library,
  public.manga_library,
  public.anime_progress_history,
  public.manga_progress_history,
  public.collections,
  public.collection_items
FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE
  public.media_titles,
  public.media_title_sources,
  public.media_title_names
TO anon, authenticated;

GRANT SELECT ON TABLE
  public.anime_library,
  public.manga_library,
  public.anime_progress_history,
  public.manga_progress_history
TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.collections,
  public.collection_items
TO authenticated;


/* ============================================================================
   USER LIBRARY RPCS
   ============================================================================ */

CREATE FUNCTION public.epsilon_add_anime_to_library(
  p_title_id UUID,
  p_status TEXT,
  p_episodes_watched INTEGER DEFAULT 0,
  p_rating NUMERIC DEFAULT NULL,
  p_is_favorite BOOLEAN DEFAULT false,
  p_started_at DATE DEFAULT NULL,
  p_completed_at DATE DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.anime_library
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_media_type TEXT;
  v_total INTEGER;
  v_archived_at TIMESTAMPTZ;
  v_library public.anime_library;
BEGIN
  SELECT auth.uid()
  INTO v_user_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  PERFORM 1
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  SELECT media_type, total_episodes, archived_at
  INTO v_media_type, v_total, v_archived_at
  FROM public.media_titles
  WHERE id = p_title_id;

  IF v_media_type <> 'anime' THEN
    RAISE EXCEPTION 'The selected title is not anime';
  END IF;

  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION
      'Archived titles cannot be newly added to a library';
  END IF;

  IF p_episodes_watched IS NULL OR p_episodes_watched < 0 THEN
    RAISE EXCEPTION 'Episode progress must be non-negative';
  END IF;

  IF v_total IS NOT NULL
     AND p_episodes_watched > v_total
  THEN
    RAISE EXCEPTION 'Episode progress exceeds the known anime total';
  END IF;

  IF p_status IS NULL
     OR p_status NOT IN (
       'Watching',
       'Completed',
       'On Hold',
       'Dropped',
       'Plan to Watch'
     )
  THEN
    RAISE EXCEPTION 'Invalid anime status';
  END IF;

  IF p_rating IS NOT NULL
     AND (
       p_rating < 0
       OR p_rating > 10
       OR p_rating <> pg_catalog.round(p_rating, 1)
     )
  THEN
    RAISE EXCEPTION 'Invalid rating';
  END IF;

  IF p_is_favorite IS NULL THEN
    RAISE EXCEPTION 'Favorite state cannot be NULL';
  END IF;

  IF p_completed_at IS NOT NULL
     AND p_started_at IS NOT NULL
     AND p_completed_at < p_started_at
  THEN
    RAISE EXCEPTION 'Completion date cannot precede start date';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.anime_library
    WHERE user_id = v_user_id
      AND title_id = p_title_id
  )
  THEN
    RAISE EXCEPTION 'This anime is already in the user library';
  END IF;

  INSERT INTO public.anime_library (
    user_id,
    title_id,
    status,
    episodes_watched,
    rating,
    is_favorite,
    started_at,
    completed_at,
    notes
  )
  VALUES (
    v_user_id,
    p_title_id,
    p_status,
    p_episodes_watched,
    p_rating,
    p_is_favorite,
    p_started_at,
    p_completed_at,
    p_notes
  )
  RETURNING *
  INTO v_library;

  RETURN v_library;
END;
$$;

CREATE FUNCTION public.epsilon_update_anime_progress(
  p_title_id UUID,
  p_status TEXT,
  p_episodes_watched INTEGER
)
RETURNS public.anime_library
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_media_type TEXT;
  v_total INTEGER;
  v_library public.anime_library;
BEGIN
  SELECT auth.uid()
  INTO v_user_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  PERFORM 1
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  SELECT media_type, total_episodes
  INTO v_media_type, v_total
  FROM public.media_titles
  WHERE id = p_title_id;

  IF v_media_type <> 'anime' THEN
    RAISE EXCEPTION 'The selected title is not anime';
  END IF;

  IF p_episodes_watched IS NULL OR p_episodes_watched < 0 THEN
    RAISE EXCEPTION 'Episode progress must be non-negative';
  END IF;

  IF v_total IS NOT NULL
     AND p_episodes_watched > v_total
  THEN
    RAISE EXCEPTION 'Episode progress exceeds the known anime total';
  END IF;

  IF p_status IS NULL
     OR p_status NOT IN (
       'Watching',
       'Completed',
       'On Hold',
       'Dropped',
       'Plan to Watch'
     )
  THEN
    RAISE EXCEPTION 'Invalid anime status';
  END IF;

  SELECT *
  INTO v_library
  FROM public.anime_library
  WHERE user_id = v_user_id
    AND title_id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Anime is not present in the user library';
  END IF;

  UPDATE public.anime_library
  SET
    status = p_status,
    episodes_watched = p_episodes_watched
  WHERE id = v_library.id
  RETURNING *
  INTO v_library;

  RETURN v_library;
END;
$$;

CREATE FUNCTION public.epsilon_update_anime_details(
  p_title_id UUID,
  p_rating NUMERIC,
  p_is_favorite BOOLEAN,
  p_started_at DATE,
  p_completed_at DATE,
  p_notes TEXT
)
RETURNS public.anime_library
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_media_type TEXT;
  v_library public.anime_library;
BEGIN
  SELECT auth.uid()
  INTO v_user_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  PERFORM 1
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  SELECT media_type
  INTO v_media_type
  FROM public.media_titles
  WHERE id = p_title_id;

  IF v_media_type <> 'anime' THEN
    RAISE EXCEPTION 'The selected title is not anime';
  END IF;

  IF p_rating IS NOT NULL
     AND (
       p_rating < 0
       OR p_rating > 10
       OR p_rating <> pg_catalog.round(p_rating, 1)
     )
  THEN
    RAISE EXCEPTION 'Invalid rating';
  END IF;

  IF p_is_favorite IS NULL THEN
    RAISE EXCEPTION 'Favorite state cannot be NULL';
  END IF;

  IF p_completed_at IS NOT NULL
     AND p_started_at IS NOT NULL
     AND p_completed_at < p_started_at
  THEN
    RAISE EXCEPTION 'Completion date cannot precede start date';
  END IF;

  SELECT *
  INTO v_library
  FROM public.anime_library
  WHERE user_id = v_user_id
    AND title_id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Anime is not present in the user library';
  END IF;

  UPDATE public.anime_library
  SET
    rating = p_rating,
    is_favorite = p_is_favorite,
    started_at = p_started_at,
    completed_at = p_completed_at,
    notes = p_notes
  WHERE id = v_library.id
  RETURNING *
  INTO v_library;

  RETURN v_library;
END;
$$;

CREATE FUNCTION public.epsilon_remove_anime_from_library(
  p_title_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_media_type TEXT;
  v_library_id UUID;
BEGIN
  SELECT auth.uid()
  INTO v_user_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  PERFORM 1
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  SELECT media_type
  INTO v_media_type
  FROM public.media_titles
  WHERE id = p_title_id;

  IF v_media_type <> 'anime' THEN
    RAISE EXCEPTION 'The selected title is not anime';
  END IF;

  SELECT id
  INTO v_library_id
  FROM public.anime_library
  WHERE user_id = v_user_id
    AND title_id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Anime is not present in the user library';
  END IF;

  DELETE FROM public.anime_library
  WHERE id = v_library_id;
END;
$$;

CREATE FUNCTION public.epsilon_add_manga_to_library(
  p_title_id UUID,
  p_status TEXT,
  p_chapters_read INTEGER DEFAULT 0,
  p_rating NUMERIC DEFAULT NULL,
  p_is_favorite BOOLEAN DEFAULT false,
  p_started_at DATE DEFAULT NULL,
  p_completed_at DATE DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.manga_library
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_media_type TEXT;
  v_total INTEGER;
  v_archived_at TIMESTAMPTZ;
  v_library public.manga_library;
BEGIN
  SELECT auth.uid()
  INTO v_user_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  PERFORM 1
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  SELECT media_type, total_chapters, archived_at
  INTO v_media_type, v_total, v_archived_at
  FROM public.media_titles
  WHERE id = p_title_id;

  IF v_media_type <> 'manga' THEN
    RAISE EXCEPTION 'The selected title is not manga';
  END IF;

  IF v_archived_at IS NOT NULL THEN
    RAISE EXCEPTION
      'Archived titles cannot be newly added to a library';
  END IF;

  IF p_chapters_read IS NULL OR p_chapters_read < 0 THEN
    RAISE EXCEPTION 'Chapter progress must be non-negative';
  END IF;

  IF v_total IS NOT NULL
     AND p_chapters_read > v_total
  THEN
    RAISE EXCEPTION 'Chapter progress exceeds the known manga total';
  END IF;

  IF p_status IS NULL
     OR p_status NOT IN (
       'Reading',
       'Completed',
       'On Hold',
       'Dropped',
       'Plan to Read'
     )
  THEN
    RAISE EXCEPTION 'Invalid manga status';
  END IF;

  IF p_rating IS NOT NULL
     AND (
       p_rating < 0
       OR p_rating > 10
       OR p_rating <> pg_catalog.round(p_rating, 1)
     )
  THEN
    RAISE EXCEPTION 'Invalid rating';
  END IF;

  IF p_is_favorite IS NULL THEN
    RAISE EXCEPTION 'Favorite state cannot be NULL';
  END IF;

  IF p_completed_at IS NOT NULL
     AND p_started_at IS NOT NULL
     AND p_completed_at < p_started_at
  THEN
    RAISE EXCEPTION 'Completion date cannot precede start date';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.manga_library
    WHERE user_id = v_user_id
      AND title_id = p_title_id
  )
  THEN
    RAISE EXCEPTION 'This manga is already in the user library';
  END IF;

  INSERT INTO public.manga_library (
    user_id,
    title_id,
    status,
    chapters_read,
    rating,
    is_favorite,
    started_at,
    completed_at,
    notes
  )
  VALUES (
    v_user_id,
    p_title_id,
    p_status,
    p_chapters_read,
    p_rating,
    p_is_favorite,
    p_started_at,
    p_completed_at,
    p_notes
  )
  RETURNING *
  INTO v_library;

  RETURN v_library;
END;
$$;

CREATE FUNCTION public.epsilon_update_manga_progress(
  p_title_id UUID,
  p_status TEXT,
  p_chapters_read INTEGER
)
RETURNS public.manga_library
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_media_type TEXT;
  v_total INTEGER;
  v_library public.manga_library;
BEGIN
  SELECT auth.uid()
  INTO v_user_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  PERFORM 1
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  SELECT media_type, total_chapters
  INTO v_media_type, v_total
  FROM public.media_titles
  WHERE id = p_title_id;

  IF v_media_type <> 'manga' THEN
    RAISE EXCEPTION 'The selected title is not manga';
  END IF;

  IF p_chapters_read IS NULL OR p_chapters_read < 0 THEN
    RAISE EXCEPTION 'Chapter progress must be non-negative';
  END IF;

  IF v_total IS NOT NULL
     AND p_chapters_read > v_total
  THEN
    RAISE EXCEPTION 'Chapter progress exceeds the known manga total';
  END IF;

  IF p_status IS NULL
     OR p_status NOT IN (
       'Reading',
       'Completed',
       'On Hold',
       'Dropped',
       'Plan to Read'
     )
  THEN
    RAISE EXCEPTION 'Invalid manga status';
  END IF;

  SELECT *
  INTO v_library
  FROM public.manga_library
  WHERE user_id = v_user_id
    AND title_id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manga is not present in the user library';
  END IF;

  UPDATE public.manga_library
  SET
    status = p_status,
    chapters_read = p_chapters_read
  WHERE id = v_library.id
  RETURNING *
  INTO v_library;

  RETURN v_library;
END;
$$;

CREATE FUNCTION public.epsilon_update_manga_details(
  p_title_id UUID,
  p_rating NUMERIC,
  p_is_favorite BOOLEAN,
  p_started_at DATE,
  p_completed_at DATE,
  p_notes TEXT
)
RETURNS public.manga_library
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_media_type TEXT;
  v_library public.manga_library;
BEGIN
  SELECT auth.uid()
  INTO v_user_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  PERFORM 1
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  SELECT media_type
  INTO v_media_type
  FROM public.media_titles
  WHERE id = p_title_id;

  IF v_media_type <> 'manga' THEN
    RAISE EXCEPTION 'The selected title is not manga';
  END IF;

  IF p_rating IS NOT NULL
     AND (
       p_rating < 0
       OR p_rating > 10
       OR p_rating <> pg_catalog.round(p_rating, 1)
     )
  THEN
    RAISE EXCEPTION 'Invalid rating';
  END IF;

  IF p_is_favorite IS NULL THEN
    RAISE EXCEPTION 'Favorite state cannot be NULL';
  END IF;

  IF p_completed_at IS NOT NULL
     AND p_started_at IS NOT NULL
     AND p_completed_at < p_started_at
  THEN
    RAISE EXCEPTION 'Completion date cannot precede start date';
  END IF;

  SELECT *
  INTO v_library
  FROM public.manga_library
  WHERE user_id = v_user_id
    AND title_id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manga is not present in the user library';
  END IF;

  UPDATE public.manga_library
  SET
    rating = p_rating,
    is_favorite = p_is_favorite,
    started_at = p_started_at,
    completed_at = p_completed_at,
    notes = p_notes
  WHERE id = v_library.id
  RETURNING *
  INTO v_library;

  RETURN v_library;
END;
$$;

CREATE FUNCTION public.epsilon_remove_manga_from_library(
  p_title_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_media_type TEXT;
  v_library_id UUID;
BEGIN
  SELECT auth.uid()
  INTO v_user_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  PERFORM 1
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  SELECT media_type
  INTO v_media_type
  FROM public.media_titles
  WHERE id = p_title_id;

  IF v_media_type <> 'manga' THEN
    RAISE EXCEPTION 'The selected title is not manga';
  END IF;

  SELECT id
  INTO v_library_id
  FROM public.manga_library
  WHERE user_id = v_user_id
    AND title_id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manga is not present in the user library';
  END IF;

  DELETE FROM public.manga_library
  WHERE id = v_library_id;
END;
$$;


/* ============================================================================
   CATALOG TOTAL RPCS
   ============================================================================ */

CREATE FUNCTION public.epsilon_set_anime_total(
  p_title_id UUID,
  p_total_episodes INTEGER
)
RETURNS public.media_titles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_media_type TEXT;
  v_invalid_progress BOOLEAN;
  v_title public.media_titles;
BEGIN
  PERFORM 1
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  SELECT media_type
  INTO v_media_type
  FROM public.media_titles
  WHERE id = p_title_id;

  IF v_media_type <> 'anime' THEN
    RAISE EXCEPTION 'The selected title is not anime';
  END IF;

  IF p_total_episodes IS NOT NULL
     AND p_total_episodes < 0
  THEN
    RAISE EXCEPTION
      'Anime total episodes must be non-negative or NULL';
  END IF;

  IF p_total_episodes IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.anime_library
      WHERE title_id = p_title_id
        AND episodes_watched > p_total_episodes
    )
    INTO v_invalid_progress;

    IF v_invalid_progress THEN
      RAISE EXCEPTION
        'Anime total cannot be lower than current user progress';
    END IF;
  END IF;

  UPDATE public.media_titles
  SET total_episodes = p_total_episodes
  WHERE id = p_title_id
  RETURNING *
  INTO v_title;

  RETURN v_title;
END;
$$;

CREATE FUNCTION public.epsilon_set_manga_total(
  p_title_id UUID,
  p_total_chapters INTEGER
)
RETURNS public.media_titles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_media_type TEXT;
  v_invalid_progress BOOLEAN;
  v_title public.media_titles;
BEGIN
  PERFORM 1
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  SELECT media_type
  INTO v_media_type
  FROM public.media_titles
  WHERE id = p_title_id;

  IF v_media_type <> 'manga' THEN
    RAISE EXCEPTION 'The selected title is not manga';
  END IF;

  IF p_total_chapters IS NOT NULL
     AND p_total_chapters < 0
  THEN
    RAISE EXCEPTION
      'Manga total chapters must be non-negative or NULL';
  END IF;

  IF p_total_chapters IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.manga_library
      WHERE title_id = p_title_id
        AND chapters_read > p_total_chapters
    )
    INTO v_invalid_progress;

    IF v_invalid_progress THEN
      RAISE EXCEPTION
        'Manga total cannot be lower than current user progress';
    END IF;
  END IF;

  UPDATE public.media_titles
  SET total_chapters = p_total_chapters
  WHERE id = p_title_id
  RETURNING *
  INTO v_title;

  RETURN v_title;
END;
$$;


/* ============================================================================
   FUNCTION OWNERSHIP
   ============================================================================ */

ALTER FUNCTION public.epsilon_set_updated_at()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_prevent_anime_identity_change()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_prevent_manga_identity_change()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_validate_anime_library_progress()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_validate_manga_library_progress()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_validate_anime_total_change()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_validate_manga_total_change()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_record_anime_initial_snapshot()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_record_anime_changed_snapshot()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_record_manga_initial_snapshot()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_record_manga_changed_snapshot()
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_add_anime_to_library(
  UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
) OWNER TO postgres;

ALTER FUNCTION public.epsilon_update_anime_progress(
  UUID, TEXT, INTEGER
) OWNER TO postgres;

ALTER FUNCTION public.epsilon_update_anime_details(
  UUID, NUMERIC, BOOLEAN, DATE, DATE, TEXT
) OWNER TO postgres;

ALTER FUNCTION public.epsilon_remove_anime_from_library(UUID)
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_add_manga_to_library(
  UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
) OWNER TO postgres;

ALTER FUNCTION public.epsilon_update_manga_progress(
  UUID, TEXT, INTEGER
) OWNER TO postgres;

ALTER FUNCTION public.epsilon_update_manga_details(
  UUID, NUMERIC, BOOLEAN, DATE, DATE, TEXT
) OWNER TO postgres;

ALTER FUNCTION public.epsilon_remove_manga_from_library(UUID)
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_set_anime_total(UUID, INTEGER)
  OWNER TO postgres;

ALTER FUNCTION public.epsilon_set_manga_total(UUID, INTEGER)
  OWNER TO postgres;


/* ============================================================================
   FUNCTION PRIVILEGES
   ============================================================================ */

REVOKE ALL ON FUNCTION
  public.epsilon_set_updated_at(),
  public.epsilon_prevent_anime_identity_change(),
  public.epsilon_prevent_manga_identity_change(),
  public.epsilon_validate_anime_library_progress(),
  public.epsilon_validate_manga_library_progress(),
  public.epsilon_validate_anime_total_change(),
  public.epsilon_validate_manga_total_change(),
  public.epsilon_record_anime_initial_snapshot(),
  public.epsilon_record_anime_changed_snapshot(),
  public.epsilon_record_manga_initial_snapshot(),
  public.epsilon_record_manga_changed_snapshot()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
  public.epsilon_add_anime_to_library(
    UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
  ),
  public.epsilon_update_anime_progress(UUID, TEXT, INTEGER),
  public.epsilon_update_anime_details(
    UUID, NUMERIC, BOOLEAN, DATE, DATE, TEXT
  ),
  public.epsilon_remove_anime_from_library(UUID),
  public.epsilon_add_manga_to_library(
    UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
  ),
  public.epsilon_update_manga_progress(UUID, TEXT, INTEGER),
  public.epsilon_update_manga_details(
    UUID, NUMERIC, BOOLEAN, DATE, DATE, TEXT
  ),
  public.epsilon_remove_manga_from_library(UUID),
  public.epsilon_set_anime_total(UUID, INTEGER),
  public.epsilon_set_manga_total(UUID, INTEGER)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
  public.epsilon_add_anime_to_library(
    UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
  ),
  public.epsilon_update_anime_progress(UUID, TEXT, INTEGER),
  public.epsilon_update_anime_details(
    UUID, NUMERIC, BOOLEAN, DATE, DATE, TEXT
  ),
  public.epsilon_remove_anime_from_library(UUID),
  public.epsilon_add_manga_to_library(
    UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
  ),
  public.epsilon_update_manga_progress(UUID, TEXT, INTEGER),
  public.epsilon_update_manga_details(
    UUID, NUMERIC, BOOLEAN, DATE, DATE, TEXT
  ),
  public.epsilon_remove_manga_from_library(UUID)
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.epsilon_set_anime_total(UUID, INTEGER),
  public.epsilon_set_manga_total(UUID, INTEGER)
TO service_role;


/* ============================================================================
   SERVICE_ROLE EFFECTIVE PRIVILEGE VERIFICATION
   ============================================================================ */

DO $$
DECLARE
  v_table TEXT;
  v_privilege TEXT;

  v_tables CONSTANT TEXT[] := ARRAY[
    'public.media_titles',
    'public.media_title_sources',
    'public.media_title_names',
    'public.anime_library',
    'public.manga_library',
    'public.anime_progress_history',
    'public.manga_progress_history',
    'public.collections',
    'public.collection_items'
  ];

  v_privileges CONSTANT TEXT[] := ARRAY[
    'INSERT',
    'UPDATE',
    'DELETE',
    'TRUNCATE'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    FOREACH v_privilege IN ARRAY v_privileges LOOP
      IF has_table_privilege(
        'service_role',
        v_table,
        v_privilege
      )
      THEN
        RAISE EXCEPTION
          'service_role retains effective % privilege on %',
          v_privilege,
          v_table;
      END IF;
    END LOOP;
  END LOOP;
END;
$$;


COMMIT;

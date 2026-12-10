BEGIN;

/*
 * Project Epsilon — MangaUpdates manga ingestion and library add.
 *
 * Extends the Phase 2F provider-neutral trust model to manga:
 *
 * - Provider trust is now scoped per media type in
 *   public.media_provider_media_types. A provider may ingest or verify
 *   titles only when its global media_providers row is trusted and enabled
 *   AND an enabled per-media row exists for that media type. Seeded:
 *   jikan/anime and mangaupdates/manga — nothing else.
 * - epsilon_add_manga_from_provider is the manga counterpart of
 *   epsilon_add_anime_from_provider: service_role only, SECURITY DEFINER.
 * - epsilon_add_verified_manga_to_library is the authenticated,
 *   owner-scoped manga add (delegates to the generic manga add).
 * - epsilon_add_manga_to_library keeps its exact existing signature,
 *   return type, owner and grant, and gains the trusted-source guard,
 *   closing the authenticated direct-RPC bypass that the anime generic
 *   add already had fixed in Phase 2F.
 * - The three anime RPCs keep their exact contracts and gain the
 *   per-media 'anime' eligibility condition, so a globally trusted
 *   provider can never ingest or verify anime without an anime row.
 *   The Jikan compatibility wrapper is unchanged (it delegates into the
 *   now per-media-checked provider RPC).
 *
 * This migration must not be applied live before disposable-database
 * verification. See the rollback notes at the end of this file.
 */

/* ============================================================================
   PER-MEDIA PROVIDER ALLOWLIST
   ============================================================================ */

CREATE TABLE public.media_provider_media_types (
  provider_id TEXT NOT NULL
    REFERENCES public.media_providers(id)
    ON DELETE RESTRICT,

  media_type TEXT NOT NULL
    CHECK (media_type IN ('anime', 'manga')),

  is_enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  PRIMARY KEY (provider_id, media_type)
);

COMMENT ON TABLE public.media_provider_media_types IS
  'Per-media-type provider allowlist. A provider is eligible for a media type only when its media_providers row is trusted and enabled AND an enabled row exists here for that media type.';

ALTER TABLE public.media_provider_media_types OWNER TO postgres;

ALTER TABLE public.media_provider_media_types ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.media_provider_media_types
FROM PUBLIC, anon, authenticated, service_role;


/*
 * Seed order is deliberate: the global registry row is inserted first and
 * asserted trusted/enabled (existing settings are never silently
 * overwritten), then the per-media rows are inserted and asserted enabled.
 */
INSERT INTO public.media_providers (id, is_trusted, is_enabled)
VALUES ('mangaupdates', true, true)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.media_providers
    WHERE id = 'mangaupdates'
      AND is_trusted
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION
      'The mangaupdates provider must be trusted and enabled';
  END IF;
END;
$$;

INSERT INTO public.media_provider_media_types (provider_id, media_type, is_enabled)
VALUES
  ('jikan', 'anime', true),
  ('mangaupdates', 'manga', true)
ON CONFLICT (provider_id, media_type) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.media_provider_media_types
    WHERE provider_id = 'jikan'
      AND media_type = 'anime'
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION 'The jikan/anime provider-media row must be enabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_provider_media_types
    WHERE provider_id = 'mangaupdates'
      AND media_type = 'manga'
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION 'The mangaupdates/manga provider-media row must be enabled';
  END IF;
END;
$$;


/* ============================================================================
   ANIME RPCS — ADD PER-MEDIA 'ANIME' ELIGIBILITY (CONTRACTS PRESERVED)
   ============================================================================ */

CREATE OR REPLACE FUNCTION public.epsilon_add_anime_from_provider(
  p_provider TEXT,
  p_provider_id TEXT,
  p_media_type TEXT,
  p_title TEXT,
  p_title_native TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_cover_image_url TEXT DEFAULT NULL,
  p_total_episodes INTEGER DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS public.media_titles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role TEXT;
  v_provider TEXT;
  v_provider_id TEXT;
  v_candidate_title_id UUID;
  v_title_id UUID;
  v_title public.media_titles;
BEGIN
  SELECT auth.role()
  INTO v_role;

  IF v_role IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION
      'Only the trusted catalog server may ingest provider metadata';
  END IF;

  v_provider := pg_catalog.lower(pg_catalog.btrim(p_provider));

  IF v_provider IS NULL OR pg_catalog.length(v_provider) = 0 THEN
    RAISE EXCEPTION 'A provider id is required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_providers
    WHERE id = v_provider
      AND is_trusted
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION
      'The provider is not trusted and enabled for catalog ingestion';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_provider_media_types
    WHERE provider_id = v_provider
      AND media_type = 'anime'
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION
      'The provider is not enabled for anime catalog ingestion';
  END IF;

  v_provider_id := pg_catalog.btrim(p_provider_id);

  IF v_provider_id IS NULL OR pg_catalog.length(v_provider_id) = 0 THEN
    RAISE EXCEPTION 'A provider title id is required';
  END IF;

  IF p_media_type IS NULL
     OR p_media_type NOT IN ('anime', 'manga')
  THEN
    RAISE EXCEPTION 'A valid media type is required';
  END IF;

  /*
   * This function ingests anime titles only. Manga ingestion is handled by
   * epsilon_add_manga_from_provider; a media_type mismatch is rejected
   * rather than silently coerced.
   */
  IF p_media_type <> 'anime' THEN
    RAISE EXCEPTION
      'Only anime titles can be ingested by this function';
  END IF;

  IF p_title IS NULL
     OR pg_catalog.length(pg_catalog.btrim(p_title)) = 0
  THEN
    RAISE EXCEPTION 'An anime title is required';
  END IF;

  IF p_total_episodes IS NOT NULL
     AND p_total_episodes < 0
  THEN
    RAISE EXCEPTION
      'Anime total episodes must be non-negative or NULL';
  END IF;

  IF p_metadata IS NOT NULL
     AND pg_catalog.jsonb_typeof(p_metadata) <> 'object'
  THEN
    RAISE EXCEPTION 'Anime metadata must be a JSON object';
  END IF;

  /*
   * Insert a candidate row before the source upsert so the source foreign
   * key is always valid. If another trusted request already owns this
   * provider source, the candidate is removed and the existing catalog
   * row is used. The unique source constraint serializes concurrent
   * ingestion requests.
   */
  INSERT INTO public.media_titles (
    media_type,
    title,
    title_native,
    description,
    cover_image_url,
    total_episodes,
    metadata
  )
  VALUES (
    'anime',
    pg_catalog.btrim(p_title),
    NULLIF(pg_catalog.btrim(p_title_native), ''),
    NULLIF(pg_catalog.btrim(p_description), ''),
    NULLIF(pg_catalog.btrim(p_cover_image_url), ''),
    p_total_episodes,
    COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id
  INTO v_candidate_title_id;

  INSERT INTO public.media_title_sources (
    title_id,
    provider,
    provider_id,
    raw_data
  )
  VALUES (
    v_candidate_title_id,
    v_provider,
    v_provider_id,
    COALESCE(p_metadata, '{}'::jsonb)
  )
  ON CONFLICT (provider, provider_id)
  DO UPDATE
  SET updated_at = pg_catalog.now()
  RETURNING title_id
  INTO v_title_id;

  IF v_candidate_title_id IS DISTINCT FROM v_title_id THEN
    DELETE FROM public.media_titles
    WHERE id = v_candidate_title_id;
  END IF;

  SELECT *
  INTO v_title
  FROM public.media_titles
  WHERE id = v_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catalog title does not exist';
  END IF;

  IF v_title.media_type <> 'anime' THEN
    RAISE EXCEPTION 'The resolved catalog title is not anime';
  END IF;

  IF v_title.archived_at IS NOT NULL THEN
    RAISE EXCEPTION
      'Archived titles cannot be newly added to a library';
  END IF;

  RETURN v_title;
END;
$$;

ALTER FUNCTION public.epsilon_add_anime_from_provider(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
) OWNER TO postgres;


CREATE OR REPLACE FUNCTION public.epsilon_add_verified_anime_to_library(
  p_title_id UUID
)
RETURNS public.anime_library
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_title public.media_titles;
BEGIN
  SELECT auth.uid()
  INTO v_user_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  SELECT *
  INTO v_title
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  IF v_title.media_type <> 'anime' THEN
    RAISE EXCEPTION 'The selected title is not anime';
  END IF;

  IF v_title.archived_at IS NOT NULL THEN
    RAISE EXCEPTION
      'Archived titles cannot be newly added to a library';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_title_sources AS s
    JOIN public.media_providers AS p
      ON p.id = s.provider
    JOIN public.media_provider_media_types AS m
      ON m.provider_id = p.id
     AND m.media_type = 'anime'
     AND m.is_enabled
    WHERE s.title_id = p_title_id
      AND p.is_trusted
      AND p.is_enabled
  )
  THEN
    RAISE EXCEPTION
      'The selected title has not been verified by a trusted catalog provider';
  END IF;

  RETURN public.epsilon_add_anime_to_library(
    p_title_id,
    'Plan to Watch',
    0,
    NULL,
    false,
    NULL,
    NULL,
    NULL
  );
END;
$$;

ALTER FUNCTION public.epsilon_add_verified_anime_to_library(UUID)
  OWNER TO postgres;


CREATE OR REPLACE FUNCTION public.epsilon_add_anime_to_library(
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

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_title_sources AS s
    JOIN public.media_providers AS p
      ON p.id = s.provider
    JOIN public.media_provider_media_types AS m
      ON m.provider_id = p.id
     AND m.media_type = 'anime'
     AND m.is_enabled
    WHERE s.title_id = p_title_id
      AND p.is_trusted
      AND p.is_enabled
  )
  THEN
    RAISE EXCEPTION
      'The selected title has not been verified by a trusted catalog provider';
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

ALTER FUNCTION public.epsilon_add_anime_to_library(
  UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
) OWNER TO postgres;


/* ============================================================================
   PROVIDER-NEUTRAL TRUSTED MANGA INGESTION
   ============================================================================
   Mirrors epsilon_add_anime_from_provider with chapters in place of
   episodes. p_provider_id is the server-derived stored identity
   (e.g. 'manga:51239621230'); p_metadata carries only the curated,
   server-built metadata object — never a full upstream payload.
   ============================================================================ */

CREATE FUNCTION public.epsilon_add_manga_from_provider(
  p_provider TEXT,
  p_provider_id TEXT,
  p_media_type TEXT,
  p_title TEXT,
  p_title_native TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_cover_image_url TEXT DEFAULT NULL,
  p_total_chapters INTEGER DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS public.media_titles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role TEXT;
  v_provider TEXT;
  v_provider_id TEXT;
  v_candidate_title_id UUID;
  v_title_id UUID;
  v_title public.media_titles;
BEGIN
  SELECT auth.role()
  INTO v_role;

  IF v_role IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION
      'Only the trusted catalog server may ingest provider metadata';
  END IF;

  v_provider := pg_catalog.lower(pg_catalog.btrim(p_provider));

  IF v_provider IS NULL OR pg_catalog.length(v_provider) = 0 THEN
    RAISE EXCEPTION 'A provider id is required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_providers
    WHERE id = v_provider
      AND is_trusted
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION
      'The provider is not trusted and enabled for catalog ingestion';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_provider_media_types
    WHERE provider_id = v_provider
      AND media_type = 'manga'
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION
      'The provider is not enabled for manga catalog ingestion';
  END IF;

  v_provider_id := pg_catalog.btrim(p_provider_id);

  IF v_provider_id IS NULL OR pg_catalog.length(v_provider_id) = 0 THEN
    RAISE EXCEPTION 'A provider title id is required';
  END IF;

  IF p_media_type IS NULL
     OR p_media_type NOT IN ('anime', 'manga')
  THEN
    RAISE EXCEPTION 'A valid media type is required';
  END IF;

  /*
   * This function ingests manga titles only. A media_type mismatch is
   * rejected rather than silently coerced.
   */
  IF p_media_type <> 'manga' THEN
    RAISE EXCEPTION
      'Only manga titles can be ingested by this function';
  END IF;

  IF p_title IS NULL
     OR pg_catalog.length(pg_catalog.btrim(p_title)) = 0
  THEN
    RAISE EXCEPTION 'A manga title is required';
  END IF;

  IF p_total_chapters IS NOT NULL
     AND p_total_chapters < 0
  THEN
    RAISE EXCEPTION
      'Manga total chapters must be non-negative or NULL';
  END IF;

  IF p_metadata IS NOT NULL
     AND pg_catalog.jsonb_typeof(p_metadata) <> 'object'
  THEN
    RAISE EXCEPTION 'Manga metadata must be a JSON object';
  END IF;

  /*
   * Insert a candidate row before the source upsert so the source foreign
   * key is always valid. If another trusted request already owns this
   * provider source, the candidate is removed and the existing catalog
   * row is used. The unique source constraint serializes concurrent
   * ingestion requests. total_episodes is intentionally omitted (NULL),
   * satisfying the media_titles media-type check for manga.
   */
  INSERT INTO public.media_titles (
    media_type,
    title,
    title_native,
    description,
    cover_image_url,
    total_chapters,
    metadata
  )
  VALUES (
    'manga',
    pg_catalog.btrim(p_title),
    NULLIF(pg_catalog.btrim(p_title_native), ''),
    NULLIF(pg_catalog.btrim(p_description), ''),
    NULLIF(pg_catalog.btrim(p_cover_image_url), ''),
    p_total_chapters,
    COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id
  INTO v_candidate_title_id;

  INSERT INTO public.media_title_sources (
    title_id,
    provider,
    provider_id,
    raw_data
  )
  VALUES (
    v_candidate_title_id,
    v_provider,
    v_provider_id,
    COALESCE(p_metadata, '{}'::jsonb)
  )
  ON CONFLICT (provider, provider_id)
  DO UPDATE
  SET updated_at = pg_catalog.now()
  RETURNING title_id
  INTO v_title_id;

  IF v_candidate_title_id IS DISTINCT FROM v_title_id THEN
    DELETE FROM public.media_titles
    WHERE id = v_candidate_title_id;
  END IF;

  SELECT *
  INTO v_title
  FROM public.media_titles
  WHERE id = v_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catalog title does not exist';
  END IF;

  IF v_title.media_type <> 'manga' THEN
    RAISE EXCEPTION 'The resolved catalog title is not manga';
  END IF;

  IF v_title.archived_at IS NOT NULL THEN
    RAISE EXCEPTION
      'Archived titles cannot be newly added to a library';
  END IF;

  RETURN v_title;
END;
$$;

ALTER FUNCTION public.epsilon_add_manga_from_provider(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
) OWNER TO postgres;


/* ============================================================================
   GENERIC MANGA LIBRARY ADD — TRUSTED-SOURCE ENFORCEMENT
   ============================================================================
   epsilon_add_manga_to_library is directly executable by authenticated
   users. The original core-migration body performed no provenance check,
   which allowed any authenticated caller to add any existing manga
   catalogue title. This replacement preserves the exact signature,
   return type, owner and grant, and all existing validation, adding only
   the trusted-source guard (global trust + enabled manga per-media row).
   ============================================================================ */

CREATE OR REPLACE FUNCTION public.epsilon_add_manga_to_library(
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

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_title_sources AS s
    JOIN public.media_providers AS p
      ON p.id = s.provider
    JOIN public.media_provider_media_types AS m
      ON m.provider_id = p.id
     AND m.media_type = 'manga'
     AND m.is_enabled
    WHERE s.title_id = p_title_id
      AND p.is_trusted
      AND p.is_enabled
  )
  THEN
    RAISE EXCEPTION
      'The selected title has not been verified by a trusted catalog provider';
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

ALTER FUNCTION public.epsilon_add_manga_to_library(
  UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
) OWNER TO postgres;


/* ============================================================================
   VERIFIED MANGA LIBRARY ADD
   ============================================================================ */

CREATE FUNCTION public.epsilon_add_verified_manga_to_library(
  p_title_id UUID
)
RETURNS public.manga_library
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_title public.media_titles;
BEGIN
  SELECT auth.uid()
  INTO v_user_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  SELECT *
  INTO v_title
  FROM public.media_titles
  WHERE id = p_title_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media title does not exist';
  END IF;

  IF v_title.media_type <> 'manga' THEN
    RAISE EXCEPTION 'The selected title is not manga';
  END IF;

  IF v_title.archived_at IS NOT NULL THEN
    RAISE EXCEPTION
      'Archived titles cannot be newly added to a library';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_title_sources AS s
    JOIN public.media_providers AS p
      ON p.id = s.provider
    JOIN public.media_provider_media_types AS m
      ON m.provider_id = p.id
     AND m.media_type = 'manga'
     AND m.is_enabled
    WHERE s.title_id = p_title_id
      AND p.is_trusted
      AND p.is_enabled
  )
  THEN
    RAISE EXCEPTION
      'The selected title has not been verified by a trusted catalog provider';
  END IF;

  RETURN public.epsilon_add_manga_to_library(
    p_title_id,
    'Plan to Read',
    0,
    NULL,
    false,
    NULL,
    NULL,
    NULL
  );
END;
$$;

ALTER FUNCTION public.epsilon_add_verified_manga_to_library(UUID)
  OWNER TO postgres;


/* ============================================================================
   FUNCTION AND TABLE PRIVILEGES
   ============================================================================ */

REVOKE ALL ON TABLE public.media_providers
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.media_provider_media_types
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.epsilon_add_anime_from_provider(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.epsilon_add_anime_from_provider(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
)
TO service_role;

REVOKE ALL ON FUNCTION public.epsilon_add_anime_from_jikan(
  INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.epsilon_add_anime_from_jikan(
  INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
)
TO service_role;

REVOKE ALL ON FUNCTION public.epsilon_add_verified_anime_to_library(UUID)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.epsilon_add_verified_anime_to_library(UUID)
TO authenticated;

REVOKE ALL ON FUNCTION public.epsilon_add_anime_to_library(
  UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.epsilon_add_anime_to_library(
  UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
)
TO authenticated;

REVOKE ALL ON FUNCTION public.epsilon_add_manga_from_provider(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.epsilon_add_manga_from_provider(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
)
TO service_role;

REVOKE ALL ON FUNCTION public.epsilon_add_verified_manga_to_library(UUID)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.epsilon_add_verified_manga_to_library(UUID)
TO authenticated;

REVOKE ALL ON FUNCTION public.epsilon_add_manga_to_library(
  UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.epsilon_add_manga_to_library(
  UUID, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT
)
TO authenticated;

-- Catalogue totals are shared-catalogue administration, not per-user
-- progress: epsilon_set_manga_total stays service_role-only, matching
-- epsilon_set_anime_total in the core migration. It is deliberately NOT
-- granted to authenticated (unlike the own-row manga progress RPCs).
REVOKE ALL ON FUNCTION public.epsilon_set_manga_total(
  UUID, INTEGER
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.epsilon_set_manga_total(
  UUID, INTEGER
)
TO service_role;


/* ============================================================================
   PRIVILEGE AND TRUST ASSERTIONS
   ============================================================================ */

DO $$
BEGIN
  -- Global registry rows must be trusted and enabled.
  IF NOT EXISTS (
    SELECT 1
    FROM public.media_providers
    WHERE id = 'jikan'
      AND is_trusted
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION 'The jikan provider must be trusted and enabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_providers
    WHERE id = 'mangaupdates'
      AND is_trusted
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION 'The mangaupdates provider must be trusted and enabled';
  END IF;

  -- Per-media rows: exactly the two seeded combinations may be enabled.
  IF NOT EXISTS (
    SELECT 1
    FROM public.media_provider_media_types
    WHERE provider_id = 'jikan'
      AND media_type = 'anime'
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION 'The jikan/anime provider-media row must be enabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_provider_media_types
    WHERE provider_id = 'mangaupdates'
      AND media_type = 'manga'
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION 'The mangaupdates/manga provider-media row must be enabled';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.media_provider_media_types
    WHERE (provider_id = 'mangaupdates' AND media_type = 'anime')
       OR (provider_id = 'jikan' AND media_type = 'manga')
  )
  THEN
    RAISE EXCEPTION 'Cross-media provider rows must not exist';
  END IF;

  -- Ingestion functions: service_role only.
  IF has_function_privilege(
    'anon',
    'public.epsilon_add_anime_from_provider(text, text, text, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'anon must not execute epsilon_add_anime_from_provider';
  END IF;

  IF has_function_privilege(
    'authenticated',
    'public.epsilon_add_anime_from_provider(text, text, text, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'authenticated must not execute epsilon_add_anime_from_provider';
  END IF;

  IF NOT has_function_privilege(
    'service_role',
    'public.epsilon_add_anime_from_provider(text, text, text, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'service_role must execute epsilon_add_anime_from_provider';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.epsilon_add_anime_from_jikan(integer, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'anon must not execute epsilon_add_anime_from_jikan';
  END IF;

  IF NOT has_function_privilege(
    'service_role',
    'public.epsilon_add_anime_from_jikan(integer, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'service_role must execute epsilon_add_anime_from_jikan';
  END IF;

  IF has_function_privilege(
    'authenticated',
    'public.epsilon_add_anime_from_jikan(integer, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'authenticated must not execute epsilon_add_anime_from_jikan';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.epsilon_add_manga_from_provider(text, text, text, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'anon must not execute epsilon_add_manga_from_provider';
  END IF;

  IF has_function_privilege(
    'authenticated',
    'public.epsilon_add_manga_from_provider(text, text, text, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'authenticated must not execute epsilon_add_manga_from_provider';
  END IF;

  IF NOT has_function_privilege(
    'service_role',
    'public.epsilon_add_manga_from_provider(text, text, text, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'service_role must execute epsilon_add_manga_from_provider';
  END IF;

  -- User library-add functions: authenticated only.
  IF has_function_privilege(
    'anon',
    'public.epsilon_add_verified_anime_to_library(uuid)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'anon must not execute epsilon_add_verified_anime_to_library';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.epsilon_add_verified_anime_to_library(uuid)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'authenticated must execute epsilon_add_verified_anime_to_library';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.epsilon_add_anime_to_library(uuid, text, integer, numeric, boolean, date, date, text)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'authenticated must execute epsilon_add_anime_to_library';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.epsilon_add_verified_manga_to_library(uuid)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'anon must not execute epsilon_add_verified_manga_to_library';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.epsilon_add_verified_manga_to_library(uuid)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'authenticated must execute epsilon_add_verified_manga_to_library';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.epsilon_add_manga_to_library(uuid, text, integer, numeric, boolean, date, date, text)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'anon must not execute epsilon_add_manga_to_library';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.epsilon_add_manga_to_library(uuid, text, integer, numeric, boolean, date, date, text)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'authenticated must execute epsilon_add_manga_to_library';
  END IF;

  IF has_function_privilege(
    'service_role',
    'public.epsilon_add_verified_anime_to_library(uuid)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'service_role must not execute epsilon_add_verified_anime_to_library';
  END IF;

  IF has_function_privilege(
    'service_role',
    'public.epsilon_add_anime_to_library(uuid, text, integer, numeric, boolean, date, date, text)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'service_role must not execute epsilon_add_anime_to_library';
  END IF;

  IF has_function_privilege(
    'service_role',
    'public.epsilon_add_verified_manga_to_library(uuid)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'service_role must not execute epsilon_add_verified_manga_to_library';
  END IF;

  IF has_function_privilege(
    'service_role',
    'public.epsilon_add_manga_to_library(uuid, text, integer, numeric, boolean, date, date, text)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'service_role must not execute epsilon_add_manga_to_library';
  END IF;

  -- Catalogue-total RPC: service_role only (see grants section above).
  IF has_function_privilege(
    'anon',
    'public.epsilon_set_manga_total(uuid, integer)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'anon must not execute epsilon_set_manga_total';
  END IF;

  IF has_function_privilege(
    'authenticated',
    'public.epsilon_set_manga_total(uuid, integer)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'authenticated must not execute epsilon_set_manga_total';
  END IF;

  IF NOT has_function_privilege(
    'service_role',
    'public.epsilon_set_manga_total(uuid, integer)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION 'service_role must execute epsilon_set_manga_total';
  END IF;

  -- Registry tables: no direct access for client or service roles.
  IF has_table_privilege('anon', 'public.media_providers', 'SELECT')
     OR has_table_privilege('authenticated', 'public.media_providers', 'SELECT')
     OR has_table_privilege('anon', 'public.media_providers', 'INSERT')
     OR has_table_privilege('authenticated', 'public.media_providers', 'INSERT')
     OR has_table_privilege('anon', 'public.media_providers', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.media_providers', 'UPDATE')
     OR has_table_privilege('anon', 'public.media_providers', 'DELETE')
     OR has_table_privilege('authenticated', 'public.media_providers', 'DELETE')
  THEN
    RAISE EXCEPTION 'anon and authenticated must not access media_providers';
  END IF;

  IF has_table_privilege('service_role', 'public.media_providers', 'SELECT')
     OR has_table_privilege('service_role', 'public.media_providers', 'INSERT')
     OR has_table_privilege('service_role', 'public.media_providers', 'UPDATE')
     OR has_table_privilege('service_role', 'public.media_providers', 'DELETE')
  THEN
    RAISE EXCEPTION 'service_role must not directly access media_providers';
  END IF;

  IF has_table_privilege('anon', 'public.media_provider_media_types', 'SELECT')
     OR has_table_privilege('authenticated', 'public.media_provider_media_types', 'SELECT')
     OR has_table_privilege('anon', 'public.media_provider_media_types', 'INSERT')
     OR has_table_privilege('authenticated', 'public.media_provider_media_types', 'INSERT')
     OR has_table_privilege('anon', 'public.media_provider_media_types', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.media_provider_media_types', 'UPDATE')
     OR has_table_privilege('anon', 'public.media_provider_media_types', 'DELETE')
     OR has_table_privilege('authenticated', 'public.media_provider_media_types', 'DELETE')
  THEN
    RAISE EXCEPTION 'anon and authenticated must not access media_provider_media_types';
  END IF;

  IF has_table_privilege('service_role', 'public.media_provider_media_types', 'SELECT')
     OR has_table_privilege('service_role', 'public.media_provider_media_types', 'INSERT')
     OR has_table_privilege('service_role', 'public.media_provider_media_types', 'UPDATE')
     OR has_table_privilege('service_role', 'public.media_provider_media_types', 'DELETE')
  THEN
    RAISE EXCEPTION 'service_role must not directly access media_provider_media_types';
  END IF;

  /*
   * Catalog writes must continue to happen only through the SECURITY
   * DEFINER ingestion functions. Reassert the existing restrictions.
   */
  IF has_table_privilege('anon', 'public.media_titles', 'INSERT')
     OR has_table_privilege('authenticated', 'public.media_titles', 'INSERT')
     OR has_table_privilege('anon', 'public.media_titles', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.media_titles', 'UPDATE')
     OR has_table_privilege('anon', 'public.media_titles', 'DELETE')
     OR has_table_privilege('authenticated', 'public.media_titles', 'DELETE')
     OR has_table_privilege('anon', 'public.media_title_sources', 'INSERT')
     OR has_table_privilege('authenticated', 'public.media_title_sources', 'INSERT')
     OR has_table_privilege('anon', 'public.media_title_sources', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.media_title_sources', 'UPDATE')
     OR has_table_privilege('anon', 'public.media_title_sources', 'DELETE')
     OR has_table_privilege('authenticated', 'public.media_title_sources', 'DELETE')
  THEN
    RAISE EXCEPTION 'anon and authenticated must not write catalog tables directly';
  END IF;

  IF has_table_privilege('service_role', 'public.media_titles', 'INSERT')
     OR has_table_privilege('service_role', 'public.media_titles', 'UPDATE')
     OR has_table_privilege('service_role', 'public.media_titles', 'DELETE')
     OR has_table_privilege('service_role', 'public.media_title_sources', 'INSERT')
     OR has_table_privilege('service_role', 'public.media_title_sources', 'UPDATE')
     OR has_table_privilege('service_role', 'public.media_title_sources', 'DELETE')
  THEN
    RAISE EXCEPTION 'service_role must not write catalog tables directly';
  END IF;
END;
$$;


/* ============================================================================
   ROLLBACK STRATEGY (manual, reviewed — not executed automatically)
   ============================================================================
   1. Revert app/api/manga/library/route.ts (remove/disable the endpoint)
      before touching the database functions it calls.
   2. DROP FUNCTION public.epsilon_add_verified_manga_to_library(UUID);
   3. DROP FUNCTION public.epsilon_add_manga_from_provider(
        TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
      );
   4. Restore epsilon_add_manga_to_library(...) from
      20261208000000_project_epsilon_core.sql.
      WARNING: doing so reintroduces the authenticated direct-call
      trusted-source bypass that this migration closes. Treat any such
      rollback as a deliberate, temporary security regression.
   5. Restore epsilon_add_anime_from_provider(...),
      epsilon_add_verified_anime_to_library(UUID) and
      epsilon_add_anime_to_library(...) from
      20261209000000_project_epsilon_provider_neutral_ingestion.sql
      (removes the per-media anime eligibility condition; the Jikan
      wrapper needs no change in either direction).
   6. DROP TABLE public.media_provider_media_types;
   7. Delete the 'mangaupdates' row from media_providers ONLY if no
      media_title_sources rows reference it — the provider foreign key
      is ON DELETE RESTRICT, so deletion fails while manga sources
      exist. Reassert the original function grants (anime ingestion ->
      service_role; anime verified/generic add -> authenticated;
      manga generic add -> authenticated).
   ============================================================================ */

COMMIT;

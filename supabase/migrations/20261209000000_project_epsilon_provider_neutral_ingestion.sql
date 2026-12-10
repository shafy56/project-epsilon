BEGIN;

/*
 * Project Epsilon — provider-neutral trusted catalog ingestion.
 *
 * This migration removes the hard-coded Jikan provider assumption while
 * preserving the existing security model:
 *
 * - Catalog writes still happen only through SECURITY DEFINER functions that
 *   are executable only by service_role.
 * - Provider trust is enforced by a database registry, not by the mere
 *   existence of a TypeScript adapter.
 * - User ownership is still derived from auth.uid() and enforced by the
 *   anime_library UNIQUE(user_id, title_id) constraint.
 * - The existing Jikan RPC keeps its exact signature, return type, owner and
 *   grants; it becomes a thin wrapper over the provider-neutral RPC.
 *
 * Only Jikan is seeded as trusted and enabled. No other provider is added.
 */

/* ============================================================================
   TRUSTED PROVIDER REGISTRY
   ============================================================================ */

CREATE TABLE public.media_providers (
  id TEXT PRIMARY KEY,
  is_trusted BOOLEAN NOT NULL DEFAULT true,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CHECK (id ~ '^[a-z0-9][a-z0-9_-]{0,63}$')
);

COMMENT ON TABLE public.media_providers IS
  'Database-enforced allowlist of catalog providers. Only providers that are both trusted and enabled may ingest catalog titles or verify user library additions.';

INSERT INTO public.media_providers (id, is_trusted, is_enabled)
VALUES ('jikan', true, true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.media_providers OWNER TO postgres;

REVOKE ALL ON TABLE public.media_providers
FROM PUBLIC, anon, authenticated, service_role;

/*
 * Constrain provider identifiers written to media_title_sources. The foreign
 * key is added NOT VALID so existing rows are not re-checked during the
 * migration; new writes are still enforced. All existing sources are expected
 * to be 'jikan' (seeded above), so VALIDATE can be run separately if desired.
 */
ALTER TABLE public.media_title_sources
  ADD CONSTRAINT media_title_sources_provider_fkey
  FOREIGN KEY (provider)
  REFERENCES public.media_providers(id)
  ON UPDATE RESTRICT
  ON DELETE RESTRICT
  NOT VALID;


/* ============================================================================
   PROVIDER-NEUTRAL TRUSTED CATALOG INGESTION
   ============================================================================ */

CREATE FUNCTION public.epsilon_add_anime_from_provider(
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
   * This function ingests anime titles only. Manga ingestion is intentionally
   * not supported in this phase; a media_type mismatch is rejected rather
   * than silently coerced.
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
   * Insert a candidate row before the source upsert so the source foreign key
   * is always valid. If another trusted request already owns this provider
   * source, the candidate is removed and the existing catalog row is used.
   * The unique source constraint serializes concurrent ingestion requests.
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


/* ============================================================================
   JIKAN COMPATIBILITY WRAPPER
   ============================================================================ */

CREATE OR REPLACE FUNCTION public.epsilon_add_anime_from_jikan(
  p_jikan_id INTEGER,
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
BEGIN
  IF p_jikan_id IS NULL OR p_jikan_id <= 0 THEN
    RAISE EXCEPTION 'A valid Jikan anime id is required';
  END IF;

  RETURN public.epsilon_add_anime_from_provider(
    'jikan',
    p_jikan_id::TEXT,
    'anime',
    p_title,
    p_title_native,
    p_description,
    p_cover_image_url,
    p_total_episodes,
    p_metadata
  );
END;
$$;

ALTER FUNCTION public.epsilon_add_anime_from_jikan(
  INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
) OWNER TO postgres;


/* ============================================================================
   PROVIDER-NEUTRAL VERIFIED LIBRARY ADD
   ============================================================================ */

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


/* ============================================================================
   GENERIC ANIME LIBRARY ADD — TRUSTED-SOURCE ENFORCEMENT
   ============================================================================
   epsilon_add_anime_to_library is directly executable by authenticated users.
   Historically it performed no provenance check, which bypassed the verified
   add wrapper. Enforce the trusted-source policy at this database boundary so
   a direct caller cannot add an untrusted catalog title. The signature,
   return type, owner and authenticated grant are preserved.
   ============================================================================ */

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
   FUNCTION AND TABLE PRIVILEGES
   ============================================================================ */

REVOKE ALL ON TABLE public.media_providers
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


/* ============================================================================
   PRIVILEGE AND TRUST ASSERTIONS
   ============================================================================ */

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.media_providers
    WHERE id = 'jikan'
      AND is_trusted
      AND is_enabled
  )
  THEN
    RAISE EXCEPTION
      'The jikan provider must be seeded as trusted and enabled';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.epsilon_add_anime_from_provider(text, text, text, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION
      'anon must not execute epsilon_add_anime_from_provider';
  END IF;

  IF has_function_privilege(
    'authenticated',
    'public.epsilon_add_anime_from_provider(text, text, text, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION
      'authenticated must not execute epsilon_add_anime_from_provider';
  END IF;

  IF NOT has_function_privilege(
    'service_role',
    'public.epsilon_add_anime_from_provider(text, text, text, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION
      'service_role must execute epsilon_add_anime_from_provider';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.epsilon_add_anime_from_jikan(integer, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION
      'anon must not execute epsilon_add_anime_from_jikan';
  END IF;

  IF NOT has_function_privilege(
    'service_role',
    'public.epsilon_add_anime_from_jikan(integer, text, text, text, text, integer, jsonb)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION
      'service_role must execute epsilon_add_anime_from_jikan';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.epsilon_add_verified_anime_to_library(uuid)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION
      'anon must not execute epsilon_add_verified_anime_to_library';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.epsilon_add_verified_anime_to_library(uuid)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION
      'authenticated must execute epsilon_add_verified_anime_to_library';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.epsilon_add_anime_to_library(uuid, text, integer, numeric, boolean, date, date, text)',
    'EXECUTE'
  )
  THEN
    RAISE EXCEPTION
      'authenticated must execute epsilon_add_anime_to_library';
  END IF;

  IF has_table_privilege('anon', 'public.media_providers', 'SELECT')
     OR has_table_privilege('authenticated', 'public.media_providers', 'SELECT')
     OR has_table_privilege('anon', 'public.media_providers', 'INSERT')
     OR has_table_privilege('authenticated', 'public.media_providers', 'INSERT')
     OR has_table_privilege('anon', 'public.media_providers', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.media_providers', 'UPDATE')
     OR has_table_privilege('anon', 'public.media_providers', 'DELETE')
     OR has_table_privilege('authenticated', 'public.media_providers', 'DELETE')
  THEN
    RAISE EXCEPTION
      'anon and authenticated must not access media_providers';
  END IF;

  IF has_table_privilege('service_role', 'public.media_providers', 'SELECT')
     OR has_table_privilege('service_role', 'public.media_providers', 'INSERT')
     OR has_table_privilege('service_role', 'public.media_providers', 'UPDATE')
     OR has_table_privilege('service_role', 'public.media_providers', 'DELETE')
  THEN
    RAISE EXCEPTION
      'service_role must not directly access media_providers';
  END IF;

  /*
   * Catalog writes must continue to happen only through the SECURITY DEFINER
   * ingestion functions. Reassert the existing table-write restrictions.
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
    RAISE EXCEPTION
      'anon and authenticated must not write catalog tables directly';
  END IF;

  IF has_table_privilege('service_role', 'public.media_titles', 'INSERT')
     OR has_table_privilege('service_role', 'public.media_titles', 'UPDATE')
     OR has_table_privilege('service_role', 'public.media_titles', 'DELETE')
     OR has_table_privilege('service_role', 'public.media_title_sources', 'INSERT')
     OR has_table_privilege('service_role', 'public.media_title_sources', 'UPDATE')
     OR has_table_privilege('service_role', 'public.media_title_sources', 'DELETE')
  THEN
    RAISE EXCEPTION
      'service_role must not write catalog tables directly';
  END IF;
END;
$$;


/* ============================================================================
   ROLLBACK STRATEGY (manual, reviewed — not executed automatically)
   ============================================================================
   To restore the pre-2F architecture:
   1. Revert app/api/anime/library/route.ts to call
      epsilon_add_anime_from_jikan(...) with the original arguments.
   2. Restore epsilon_add_anime_from_jikan(...),
      epsilon_add_verified_anime_to_library(UUID) and
      epsilon_add_anime_to_library(...) from
      20261208010000_project_epsilon_jikan_catalog_ingestion.sql and
      20261208000000_project_epsilon_core.sql respectively (this reinstates the
      Jikan-only check and removes the trusted-source guard from the generic
      add — note that this also reinstates the documented direct-add bypass).
   3. DROP FUNCTION public.epsilon_add_anime_from_provider(
        TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
      );
   4. ALTER TABLE public.media_title_sources
        DROP CONSTRAINT IF EXISTS media_title_sources_provider_fkey;
   5. DROP TABLE IF EXISTS public.media_providers;
   6. Reassert the original function grants (Jikan ingestion → service_role;
      verified add → authenticated; generic add → authenticated).
   ============================================================================ */

COMMIT;

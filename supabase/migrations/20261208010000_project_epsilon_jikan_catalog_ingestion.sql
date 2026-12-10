BEGIN;

/*
 * This migration separates trusted catalog ingestion from user library
 * ownership:
 *
 * - epsilon_add_anime_from_jikan is callable only by service_role.
 * - epsilon_add_verified_anime_to_library accepts only a catalog title id,
 *   verifies that it came from Jikan, and adds it for auth.uid().
 *
 * The service_role key must remain in the server environment. It must never
 * be prefixed with NEXT_PUBLIC_ or sent to browser code.
 */

DROP FUNCTION IF EXISTS public.epsilon_add_anime_from_jikan(
  INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
);

DROP FUNCTION IF EXISTS public.epsilon_add_verified_anime_to_library(UUID);


/* ============================================================================
   TRUSTED JIKAN CATALOG INGESTION
   ============================================================================ */

CREATE FUNCTION public.epsilon_add_anime_from_jikan(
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
DECLARE
  v_role TEXT;
  v_candidate_title_id UUID;
  v_title_id UUID;
  v_title public.media_titles;
BEGIN
  SELECT auth.role()
  INTO v_role;

  IF v_role IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION
      'Only the trusted catalog server may ingest Jikan metadata';
  END IF;

  IF p_jikan_id IS NULL OR p_jikan_id <= 0 THEN
    RAISE EXCEPTION 'A valid Jikan anime id is required';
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
   * is always valid. If another trusted request already owns this Jikan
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
    'jikan',
    p_jikan_id::TEXT,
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
    RAISE EXCEPTION 'Jikan catalog title does not exist';
  END IF;

  IF v_title.media_type <> 'anime' THEN
    RAISE EXCEPTION 'The selected catalog title is not anime';
  END IF;

  IF v_title.archived_at IS NOT NULL THEN
    RAISE EXCEPTION
      'Archived titles cannot be newly added to a library';
  END IF;

  RETURN v_title;
END;
$$;

ALTER FUNCTION public.epsilon_add_anime_from_jikan(
  INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB
) OWNER TO postgres;


/* ============================================================================
   OWNER-SCOPED VERIFIED LIBRARY ADD
   ============================================================================ */

CREATE FUNCTION public.epsilon_add_verified_anime_to_library(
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
    FROM public.media_title_sources
    WHERE title_id = p_title_id
      AND provider = 'jikan'
  )
  THEN
    RAISE EXCEPTION
      'The selected title has not been verified by the Jikan catalog server';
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
   FUNCTION EXECUTE PRIVILEGES
   ============================================================================ */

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

COMMIT;

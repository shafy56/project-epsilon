import { createAdminClient } from "../../../../lib/supabase/admin";
import { getJikanAnime } from "../../../../lib/anime/jikan";
import { createClient } from "../../../../lib/supabase/server";

type AddAnimeRequest = {
  malId?: unknown;
};

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return Response.json(
        { error: "You must be signed in to add anime." },
        { status: 401 },
      );
    }

    const body = (await request.json()) as AddAnimeRequest;
    const malId =
      typeof body.malId === "number"
        ? body.malId
        : typeof body.malId === "string"
          ? Number(body.malId)
          : NaN;

    if (!Number.isSafeInteger(malId) || malId <= 0) {
      return Response.json(
        { error: "A valid anime result is required." },
        { status: 400 },
      );
    }

    const anime = await getJikanAnime(malId);
    if (anime.mal_id !== malId) {
      return Response.json(
        { error: "The anime provider returned an unexpected result." },
        { status: 502 },
      );
    }

    const adminSupabase = createAdminClient();
    const { data: catalogData, error: catalogError } =
      await adminSupabase.rpc("epsilon_add_anime_from_provider", {
        p_provider: "jikan",
        p_provider_id: String(anime.mal_id),
        p_media_type: "anime",
        p_title: anime.title?.trim() || "Untitled anime",
        p_title_native: anime.title_japanese?.trim() || null,
        p_description: anime.synopsis?.trim() || null,
        p_cover_image_url:
          anime.images?.webp?.large_image_url ??
          anime.images?.jpg?.large_image_url ??
          anime.images?.webp?.image_url ??
          anime.images?.jpg?.image_url ??
          null,
        p_total_episodes: anime.episodes ?? null,
        p_metadata: {
          provider: "jikan",
          mal_id: anime.mal_id,
          title: anime.title ?? null,
          title_english: anime.title_english ?? null,
          title_japanese: anime.title_japanese ?? null,
          year: anime.year ?? null,
          aired_from: anime.aired?.from ?? null,
          type: anime.type ?? null,
          status: anime.status ?? null,
          genres:
            anime.genres?.map((genre) => genre.name).filter(Boolean) ?? [],
        },
      });

    if (catalogError) {
      const message = catalogError.message.toLowerCase();

      if (
        catalogError.code === "PGRST202" ||
        message.includes("epsilon_add_anime_from_provider") ||
        message.includes("epsilon_add_anime_from_jikan")
      ) {
        return Response.json(
          {
            error:
              "Anime catalog insertion is not enabled yet. An administrator must apply the pending catalog-ingestion migration and configure the trusted server key.",
            code: "catalog_migration_required",
          },
          { status: 503 },
        );
      }

      if (message.includes("archived")) {
        return Response.json(
          { error: "Archived anime cannot be newly added.", code: "archived" },
          { status: 409 },
        );
      }

      return Response.json(
        { error: "We could not verify this anime with the catalog." },
        { status: 502 },
      );
    }

    const catalogTitle = Array.isArray(catalogData)
      ? catalogData[0]
      : catalogData;

    if (!catalogTitle || typeof catalogTitle.id !== "string") {
      return Response.json(
        { error: "The verified anime catalog response was invalid." },
        { status: 502 },
      );
    }

    const { data: libraryEntry, error: libraryError } = await supabase.rpc(
      "epsilon_add_verified_anime_to_library",
      { p_title_id: catalogTitle.id },
    );

    if (libraryError) {
      const message = libraryError.message.toLowerCase();

      if (message.includes("already in the user library")) {
        return Response.json(
          { error: "This anime is already in your library.", code: "duplicate" },
          { status: 409 },
        );
      }

      return Response.json(
        { error: "We could not add this anime to your library." },
        { status: 500 },
      );
    }

    return Response.json({ libraryEntry });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json(
        { error: "The add request was invalid." },
        { status: 400 },
      );
    }

    if (
      error instanceof Error &&
      error.message.includes("SUPABASE_SERVICE_ROLE_KEY")
    ) {
      return Response.json(
        {
          error:
            "The trusted catalog server is not configured. An administrator must set SUPABASE_SERVICE_ROLE_KEY.",
          code: "server_configuration_required",
        },
        { status: 503 },
      );
    }

    return Response.json(
      { error: "We could not add this anime right now. Please try again." },
      { status: 502 },
    );
  }
}

import { createAdminClient } from "../../../../lib/supabase/admin";
import {
  getMangaUpdatesDetailsRecord,
  getMangaUpdatesStoredProviderId,
  mangaupdatesMediaProvider,
} from "../../../../lib/media/providers/mangaupdates";
import { MediaProviderError } from "../../../../lib/media/providers/provider";
import { createClient } from "../../../../lib/supabase/server";
import type { MangaUpdatesSeriesRecord } from "../../../../lib/mangaupdates/client";

type AddMangaRequest = {
  providerId?: unknown;
  externalId?: unknown;
};

const DEFAULT_ADD_ERROR_MESSAGE =
  "We could not add this manga to your library right now. Please try again.";

function parseNativeExternalId(value: unknown): string | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  }
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return null;
  }
  return Number.isSafeInteger(Number(trimmed)) ? trimmed : null;
}

function getDetailsErrorResponse(error: unknown): Response | null {
  if (error instanceof MediaProviderError) {
    if (error.code === "invalid_request") {
      return Response.json(
        { error: "A valid manga result is required." },
        { status: 400 },
      );
    }
    if (error.code === "not_found") {
      return Response.json(
        { error: "That manga could not be found." },
        { status: 404 },
      );
    }
    if (error.code === "rate_limited") {
      return Response.json(
        {
          error:
            "Manga catalog is temporarily rate limited. Please wait a moment and try again.",
        },
        { status: 429 },
      );
    }
    if (error.code === "timeout" || error.code === "aborted") {
      return Response.json(
        { error: "Manga catalog took too long. Please try again." },
        { status: 504 },
      );
    }
    return null;
  }

  if (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  ) {
    return Response.json(
      { error: "Manga catalog took too long. Please try again." },
      { status: 504 },
    );
  }

  return null;
}

/**
 * Bounded, curated metadata stored with the catalogue title/source. Built
 * only from the validated server-fetched record — never from the request —
 * and never the full upstream payload. Provider text (including markdown)
 * is stored as plain text only.
 */
function buildMangaMetadata(
  record: MangaUpdatesSeriesRecord,
  storedProviderId: string,
): Record<string, unknown> {
  return {
    provider: "mangaupdates",
    provider_type: record.type,
    series_id: record.seriesId,
    stored_provider_id: storedProviderId,
    title: record.title,
    url: record.url,
    description: record.description,
    cover_image_url: record.imageOriginalUrl ?? record.imageThumbUrl,
    year: record.year,
    latest_chapter: record.latestChapter,
    genres: [...record.genres],
    completed: record.completed,
    licensed: record.licensed,
    status_raw: record.statusRaw,
    bayesian_rating: record.bayesianRating,
    rating_votes: record.ratingVotes,
    last_updated: record.lastUpdated,
    authors: record.authors.map((author) => ({
      name: author.name,
      type: author.type,
      author_id: author.authorId,
      url: author.url,
    })),
    publishers: record.publishers.map((publisher) => ({
      name: publisher.name,
      type: publisher.type,
      url: publisher.url,
    })),
    categories: [...record.categories],
    associated_titles: [...record.associatedTitles],
    related_series: record.relatedSeries.map((related) => ({
      relation_type: related.relationType,
      related_series_id: related.relatedSeriesId,
      name: related.name,
      url: related.url,
    })),
  };
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return Response.json(
        { error: "You must be signed in to add manga." },
        { status: 401 },
      );
    }

    const body = (await request.json()) as AddMangaRequest;

    const providerId =
      typeof body.providerId === "string" ? body.providerId.trim() : null;
    const nativeExternalId = parseNativeExternalId(body.externalId);

    if (providerId !== "mangaupdates" || nativeExternalId === null) {
      return Response.json(
        { error: "A valid manga result is required." },
        { status: 400 },
      );
    }

    if (!mangaupdatesMediaProvider.capabilities.manga) {
      return Response.json(
        { error: "We could not verify this manga with the catalog." },
        { status: 502 },
      );
    }

    let details;
    try {
      details = await getMangaUpdatesDetailsRecord({
        mediaType: "manga",
        externalId: nativeExternalId,
        signal: request.signal,
      });
    } catch (error) {
      const mapped = getDetailsErrorResponse(error);
      if (mapped !== null) {
        return mapped;
      }
      return Response.json(
        { error: "We could not verify this manga with the catalog." },
        { status: 502 },
      );
    }

    if (details === null) {
      // Unsupported series type — never coerced into manga.
      return Response.json(
        { error: "A valid manga result is required." },
        { status: 400 },
      );
    }

    const { normalized, record } = details;

    if (
      record.seriesId !== nativeExternalId ||
      normalized.externalIds.mangaupdates !== nativeExternalId ||
      normalized.mediaType !== "manga"
    ) {
      return Response.json(
        { error: "The manga provider returned an unexpected result." },
        { status: 502 },
      );
    }

    const storedProviderId = getMangaUpdatesStoredProviderId(record);

    const adminSupabase = createAdminClient();
    const { data: catalogData, error: catalogError } =
      await adminSupabase.rpc("epsilon_add_manga_from_provider", {
        p_provider: "mangaupdates",
        p_provider_id: storedProviderId,
        p_media_type: "manga",
        p_title: normalized.title,
        p_title_native: null,
        p_description: normalized.synopsis,
        p_cover_image_url: normalized.coverImageUrl,
        p_total_chapters: normalized.chapterCount,
        p_metadata: buildMangaMetadata(record, storedProviderId),
      });

    if (catalogError) {
      const message = catalogError.message.toLowerCase();

      if (
        catalogError.code === "PGRST202" ||
        message.includes("epsilon_add_manga_from_provider")
      ) {
        return Response.json(
          {
            error:
              "Manga catalog insertion is not enabled yet. An administrator must apply the pending catalog-ingestion migration and configure the trusted server key.",
            code: "catalog_migration_required",
          },
          { status: 503 },
        );
      }

      if (message.includes("archived")) {
        return Response.json(
          { error: "Archived manga cannot be newly added.", code: "archived" },
          { status: 409 },
        );
      }

      return Response.json(
        { error: "We could not verify this manga with the catalog." },
        { status: 502 },
      );
    }

    const catalogTitle = Array.isArray(catalogData)
      ? catalogData[0]
      : catalogData;

    if (!catalogTitle || typeof catalogTitle.id !== "string") {
      return Response.json(
        { error: "The verified manga catalog response was invalid." },
        { status: 502 },
      );
    }

    const { data: libraryEntry, error: libraryError } = await supabase.rpc(
      "epsilon_add_verified_manga_to_library",
      { p_title_id: catalogTitle.id },
    );

    if (libraryError) {
      const message = libraryError.message.toLowerCase();

      if (
        libraryError.code === "23505" ||
        message.includes("already in the user library")
      ) {
        return Response.json(
          { error: "This manga is already in your library.", code: "duplicate" },
          { status: 409 },
        );
      }

      return Response.json(
        { error: "We could not add this manga to your library." },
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

    return Response.json({ error: DEFAULT_ADD_ERROR_MESSAGE }, { status: 502 });
  }
}

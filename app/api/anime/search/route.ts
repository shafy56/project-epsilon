import type { AnimeSearchResult } from "../../../../lib/anime";
import { jikanMediaProvider } from "../../../../lib/media/providers/jikan";
import {
  DEFAULT_SEARCH_LIMIT,
  searchMedia,
  toClientMediaSearchResponse,
} from "../../../../lib/media/search";
import type {
  MediaSearchResult,
  ProviderErrorCode,
  ProviderStatus,
} from "../../../../lib/media/types";
import { createClient } from "../../../../lib/supabase/server";

const DEFAULT_SEARCH_ERROR_MESSAGE =
  "Anime search is temporarily unavailable. Please try again.";

function toAnimeSearchResult(
  media: MediaSearchResult,
): AnimeSearchResult | null {
  const malId = Number(media.externalIds.jikan);

  if (!Number.isSafeInteger(malId) || malId <= 0) {
    return null;
  }

  const title = media.title.trim();

  if (!title) {
    return null;
  }

  return {
    malId,
    title,
    titleEnglish: media.englishTitle,
    titleJapanese: media.nativeTitle,
    coverImageUrl: media.coverImageUrl,
    year: media.year,
    type: media.format,
    status: media.status,
    episodes: media.episodeCount,
    synopsis: media.synopsis,
    genres: media.genres,
  };
}

function getProviderErrorCode(
  statuses: readonly ProviderStatus[],
): ProviderErrorCode | null {
  for (const status of statuses) {
    if (status.status === "error") {
      return status.error.code;
    }
  }

  return null;
}

function getSearchErrorStatus(code: ProviderErrorCode | null): number {
  if (code === "rate_limited") {
    return 429;
  }

  if (code === "timeout" || code === "aborted") {
    return 504;
  }

  return 502;
}

function getSearchErrorMessage(code: ProviderErrorCode | null): string {
  if (code === "rate_limited") {
    return "Anime search is temporarily rate limited. Please wait a moment and try again.";
  }

  if (code === "timeout" || code === "aborted") {
    return "Anime search took too long. Please try again.";
  }

  return DEFAULT_SEARCH_ERROR_MESSAGE;
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return Response.json(
        { error: "You must be signed in to search for anime." },
        { status: 401 },
      );
    }

    const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";

    if (query.length < 2) {
      return Response.json({ results: [] });
    }

    if (query.length > 80) {
      return Response.json(
        { error: "Search terms must be 80 characters or fewer." },
        { status: 400 },
      );
    }

    const serverResponse = await searchMedia({
      query,
      mediaType: "anime",
      providers: [jikanMediaProvider],
      limit: DEFAULT_SEARCH_LIMIT,
      signal: request.signal,
    });
    const clientResponse = toClientMediaSearchResponse(serverResponse);

    const results = clientResponse.results
      .map(toAnimeSearchResult)
      .filter((result): result is AnimeSearchResult => result !== null);

    if (clientResponse.results.length > 0 && results.length === 0) {
      return Response.json(
        { error: DEFAULT_SEARCH_ERROR_MESSAGE },
        { status: 502 },
      );
    }

    if (
      clientResponse.outcome === "failure" ||
      (clientResponse.outcome === "partial" && results.length === 0)
    ) {
      const code = getProviderErrorCode(clientResponse.statuses);

      return Response.json(
        { error: getSearchErrorMessage(code) },
        { status: getSearchErrorStatus(code) },
      );
    }

    return Response.json({ results });
  } catch {
    return Response.json(
      { error: DEFAULT_SEARCH_ERROR_MESSAGE },
      { status: 502 },
    );
  }
}

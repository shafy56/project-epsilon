import type { MangaSearchResult } from "../../../../lib/manga";
import { mangaupdatesMediaProvider } from "../../../../lib/media/providers/mangaupdates";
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

const MAX_SEARCH_LIMIT = 12;
const MAX_QUERY_LENGTH = 80;

const DEFAULT_SEARCH_ERROR_MESSAGE =
  "Manga search is temporarily unavailable. Please try again.";

function parsePositiveSafeIntegerId(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return null;
  }
  return Number.isSafeInteger(Number(trimmed)) ? trimmed : null;
}

function toSafeHttpsUrl(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

function toMangaSearchResult(
  media: MediaSearchResult,
): MangaSearchResult | null {
  if (media.mediaType !== "manga") {
    return null;
  }

  const externalId = parsePositiveSafeIntegerId(
    media.externalIds.mangaupdates,
  );
  if (externalId === null) {
    return null;
  }

  const title = media.title.trim();
  if (!title) {
    return null;
  }

  const source = media.sources.find(
    (candidate) => candidate.providerId === "mangaupdates",
  );

  return {
    externalId,
    title,
    synopsis: media.synopsis,
    coverImageUrl: toSafeHttpsUrl(media.coverImageUrl),
    year: media.year,
    format: media.format,
    chapterCount: media.chapterCount,
    genres: [...media.genres],
    providerId: "mangaupdates",
    providerName: "MangaUpdates",
    providerUrl: toSafeHttpsUrl(source?.providerUrl ?? null),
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
    return "Manga search is temporarily rate limited. Please wait a moment and try again.";
  }
  if (code === "timeout" || code === "aborted") {
    return "Manga search took too long. Please try again.";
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
        { error: "You must be signed in to search for manga." },
        { status: 401 },
      );
    }

    const searchParams = new URL(request.url).searchParams;
    const query = searchParams.get("q")?.trim() ?? "";

    if (query.length < 2) {
      return Response.json({ results: [] });
    }

    if (query.length > MAX_QUERY_LENGTH) {
      return Response.json(
        { error: "Search terms must be 80 characters or fewer." },
        { status: 400 },
      );
    }

    let limit = DEFAULT_SEARCH_LIMIT;
    const rawLimit = searchParams.get("limit");
    if (rawLimit !== null) {
      const parsedLimit = Number(rawLimit);
      if (
        !/^\d+$/.test(rawLimit.trim()) ||
        !Number.isSafeInteger(parsedLimit) ||
        parsedLimit < 1
      ) {
        return Response.json(
          { error: "Invalid result limit." },
          { status: 400 },
        );
      }
      limit = Math.min(parsedLimit, MAX_SEARCH_LIMIT);
    }

    // Provider-availability guard: a misconfigured or unsupported provider
    // must never masquerade as a legitimate empty search.
    if (!mangaupdatesMediaProvider.capabilities.manga) {
      return Response.json(
        { error: DEFAULT_SEARCH_ERROR_MESSAGE },
        { status: 502 },
      );
    }

    const serverResponse = await searchMedia({
      query,
      mediaType: "manga",
      providers: [mangaupdatesMediaProvider],
      limit,
      signal: request.signal,
    });
    const clientResponse = toClientMediaSearchResponse(serverResponse);

    const results = clientResponse.results
      .map(toMangaSearchResult)
      .filter((result): result is MangaSearchResult => result !== null);

    if (clientResponse.results.length > 0 && results.length === 0) {
      return Response.json(
        { error: DEFAULT_SEARCH_ERROR_MESSAGE },
        { status: 502 },
      );
    }

    const allSkipped =
      clientResponse.statuses.length > 0 &&
      clientResponse.statuses.every((status) => status.status === "skipped");
    if (allSkipped) {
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

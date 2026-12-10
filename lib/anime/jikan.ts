import type { AnimeSearchResult } from "../anime";

export type JikanAnime = {
  mal_id: number;
  title?: string | null;
  title_english?: string | null;
  title_japanese?: string | null;
  images?: {
    jpg?: {
      image_url?: string | null;
      large_image_url?: string | null;
    };
    webp?: {
      image_url?: string | null;
      large_image_url?: string | null;
    };
  };
  year?: number | null;
  aired?: {
    from?: string | null;
    to?: string | null;
  };
  season?: string | null;
  type?: string | null;
  status?: string | null;
  episodes?: number | null;
  synopsis?: string | null;
  genres?: Array<{ name?: string | null }>;
};

export type JikanRequestOptions = {
  /** Optional caller cancellation. Aborting it cancels the upstream request. */
  signal?: AbortSignal;
  /** Per-request timeout. Defaults to 8 seconds. */
  timeoutMs?: number;
};

type JikanResponse = {
  data?: JikanAnime[];
};

type JikanDetailsResponse = {
  data?: JikanAnime;
};

const JIKAN_BASE_URL = "https://api.jikan.moe/v4";
const JIKAN_TIMEOUT_MS = 8_000;

const JIKAN_HEADERS = {
  Accept: "application/json",
  "User-Agent": "Project Epsilon/1.0",
};

type JikanRequestController = {
  signal: AbortSignal;
  cleanup: () => void;
};

/**
 * Combine caller cancellation with the provider timeout into one signal.
 * The returned cleanup clears the timer and removes the caller listener.
 */
function createJikanRequestController(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): JikanRequestController {
  const controller = new AbortController();
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  let callerAbortHandler: (() => void) | undefined;

  const abort = () => {
    if (!controller.signal.aborted) {
      controller.abort();
    }

    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
      timeoutHandle = undefined;
    }
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerAbortHandler = abort;
      callerSignal.addEventListener("abort", callerAbortHandler, {
        once: true,
      });
    }
  }

  if (!controller.signal.aborted) {
    timeoutHandle = setTimeout(abort, timeoutMs);
  }

  return {
    signal: controller.signal,
    cleanup() {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
        timeoutHandle = undefined;
      }

      if (callerSignal && callerAbortHandler) {
        callerSignal.removeEventListener("abort", callerAbortHandler);
        callerAbortHandler = undefined;
      }
    },
  };
}

async function fetchJikan<T>(
  path: string,
  options: JikanRequestOptions = {},
): Promise<T> {
  const { signal, cleanup } = createJikanRequestController(
    options.signal,
    options.timeoutMs ?? JIKAN_TIMEOUT_MS,
  );

  try {
    const response = await fetch(`${JIKAN_BASE_URL}${path}`, {
      headers: JIKAN_HEADERS,
      signal,
    });

    if (!response.ok) {
      const error = new Error(`Jikan responded with ${response.status}`);
      error.name =
        response.status === 429 ? "JikanRateLimitError" : "JikanError";
      throw error;
    }

    return (await response.json()) as T;
  } finally {
    cleanup();
  }
}

async function fetchJikanSearch(
  query: string,
  options?: JikanRequestOptions,
): Promise<JikanAnime[]> {
  const encodedQuery = encodeURIComponent(query);
  const payload = await fetchJikan<JikanResponse>(
    `/anime?q=${encodedQuery}&limit=12&sfw=true&order_by=title&sort=asc`,
    options,
  );

  return (payload.data ?? []).filter(
    (anime) => Number.isInteger(anime.mal_id) && anime.mal_id > 0,
  );
}

async function fetchJikanDetails(
  malId: number,
  options?: JikanRequestOptions,
): Promise<JikanAnime> {
  const payload = await fetchJikan<JikanDetailsResponse>(
    `/anime/${malId}/full`,
    options,
  );

  if (!payload.data || payload.data.mal_id !== malId) {
    throw new Error("Jikan returned no anime details");
  }

  return payload.data;
}

function getCoverImageUrl(anime: JikanAnime) {
  return (
    anime.images?.webp?.large_image_url ??
    anime.images?.jpg?.large_image_url ??
    anime.images?.webp?.image_url ??
    anime.images?.jpg?.image_url ??
    null
  );
}

function getReleaseYear(anime: JikanAnime) {
  return (
    anime.year ??
    (anime.aired?.from ? new Date(anime.aired.from).getUTCFullYear() : null)
  );
}

export function normalizeJikanAnime(anime: JikanAnime): AnimeSearchResult {
  return {
    malId: anime.mal_id,
    title: anime.title?.trim() || "Untitled anime",
    titleEnglish: anime.title_english?.trim() || null,
    titleJapanese: anime.title_japanese?.trim() || null,
    coverImageUrl: getCoverImageUrl(anime),
    year: getReleaseYear(anime),
    type: anime.type ?? null,
    status: anime.status ?? null,
    episodes: anime.episodes ?? null,
    synopsis: anime.synopsis?.trim() || null,
    genres:
      anime.genres
        ?.map((genre) => genre.name?.trim())
        .filter((genre): genre is string => Boolean(genre)) ?? [],
  };
}

/**
 * Signal-aware raw search. Returns validated Jikan anime entries without the
 * legacy `AnimeSearchResult` projection.
 */
export async function searchJikanAnimeRaw(
  query: string,
  options?: JikanRequestOptions,
): Promise<JikanAnime[]> {
  return fetchJikanSearch(query, options);
}

/** Signal-aware raw details. */
export async function getJikanAnimeRaw(
  malId: number,
  options?: JikanRequestOptions,
): Promise<JikanAnime> {
  return fetchJikanDetails(malId, options);
}

export async function searchJikanAnime(query: string) {
  const anime = await searchJikanAnimeRaw(query);

  return anime.map(normalizeJikanAnime);
}

export async function getJikanAnime(malId: number) {
  return getJikanAnimeRaw(malId);
}

export function getJikanErrorMessage(error: unknown) {
  if (error instanceof Error && error.name === "JikanRateLimitError") {
    return "Anime search is temporarily rate limited. Please wait a moment and try again.";
  }

  if (error instanceof Error && error.name === "AbortError") {
    return "Anime search took too long. Please try again.";
  }

  return "Anime search is temporarily unavailable. Please try again.";
}

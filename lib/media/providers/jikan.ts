import "server-only";

import {
  getJikanAnimeRaw,
  searchJikanAnimeRaw,
  type JikanAnime,
} from "../../anime/jikan";
import type {
  NormalizedMediaTitle,
  ProviderErrorCode,
  ProviderRawPayload,
} from "../types";
import {
  MediaProviderError,
  type MediaProvider,
  type ProviderCapabilities,
  type ProviderDetailsInput,
  type ProviderSearchInput,
  type ProviderSearchOutput,
} from "./provider";

/** Stable provider id; matches the existing database `provider = 'jikan'`. */
export const JIKAN_PROVIDER_ID = "jikan";

const JIKAN_PROVIDER_LABEL = "Jikan";
const MAL_ANIME_URL_BASE = "https://myanimelist.net/anime";

/**
 * `lib/anime/jikan.ts` hard-codes `limit=12` on its search request, so this
 * adapter can only narrow that result set. Requesting more than 12 results
 * would require a change to the Jikan client, which is out of scope here.
 */
const JIKAN_SEARCH_RESULT_LIMIT = 12;

const JIKAN_HTTP_STATUS_PATTERN = /responded with (\d{3})/;

const JIKAN_CAPABILITIES: ProviderCapabilities = {
  anime: true,
  manga: false,
  details: true,
};

/**
 * Jikan adapter for the provider-independent media foundation.
 *
 * It translates raw Jikan entries into `NormalizedMediaTitle`, keeps raw
 * payloads in the server-only `raw` array, and maps Jikan failures to
 * `MediaProviderError` codes the orchestrator understands.
 */
export const jikanMediaProvider: MediaProvider = {
  id: JIKAN_PROVIDER_ID,
  label: JIKAN_PROVIDER_LABEL,
  capabilities: JIKAN_CAPABILITIES,
  search: searchJikan,
  getDetails: getJikanDetails,
};

async function searchJikan(
  input: ProviderSearchInput,
): Promise<ProviderSearchOutput> {
  if (input.mediaType !== "anime") {
    return { results: [], raw: [] };
  }

  const limit = normalizeSearchLimit(input.limit);
  const anime = await fetchJikanSearch(input.query, input.signal);
  const fetchedAt = new Date().toISOString();
  const results: NormalizedMediaTitle[] = [];
  const raw: ProviderRawPayload[] = [];

  for (const entry of anime) {
    if (results.length >= limit) {
      break;
    }

    const normalized = normalizeJikanAnime(entry, fetchedAt);

    if (!normalized) {
      // A single unusable record must not fail the whole provider response.
      continue;
    }

    results.push(normalized);
    raw.push(createRawPayload(entry, normalized, fetchedAt));
  }

  if (anime.length > 0 && results.length === 0) {
    // Jikan replied with records, but none satisfied the normalized contract.
    // Treat that as an invalid response instead of a misleading empty success.
    throw new MediaProviderError(
      "invalid_response",
      "Jikan returned no usable anime entries.",
    );
  }

  return { results, raw };
}

async function getJikanDetails(
  input: ProviderDetailsInput,
): Promise<NormalizedMediaTitle | null> {
  if (input.mediaType !== "anime") {
    return null;
  }

  const malId = parsePositiveSafeInteger(input.externalId);

  if (malId === null) {
    throw new MediaProviderError(
      "invalid_request",
      "The supplied Jikan anime id is invalid.",
    );
  }

  const anime = await fetchJikanDetails(malId, input.signal);
  const normalized = normalizeJikanAnime(anime, new Date().toISOString());

  if (!normalized) {
    throw new MediaProviderError(
      "invalid_response",
      "Jikan returned an unusable anime entry.",
    );
  }

  return normalized;
}

async function fetchJikanSearch(
  query: string,
  signal: AbortSignal,
): Promise<JikanAnime[]> {
  try {
    return await searchJikanAnimeRaw(query, { signal });
  } catch (error) {
    throwJikanError(error, signal);
  }
}

async function fetchJikanDetails(
  malId: number,
  signal: AbortSignal,
): Promise<JikanAnime> {
  try {
    return await getJikanAnimeRaw(malId, { signal });
  } catch (error) {
    throwJikanError(error, signal);
  }
}

/**
 * Convert one raw Jikan entry into the provider-neutral shape. Returns `null`
 * when the entry cannot satisfy the normalized contract (for example, no usable
 * MAL id or title) so callers can skip it instead of inventing metadata.
 */
function normalizeJikanAnime(
  anime: JikanAnime,
  fetchedAt: string,
): NormalizedMediaTitle | null {
  const externalId = getExternalId(anime.mal_id);

  if (externalId === null) {
    return null;
  }

  const title = trimToNull(anime.title);

  if (title === null) {
    return null;
  }

  const providerUrl = `${MAL_ANIME_URL_BASE}/${externalId}`;

  return {
    mediaType: "anime",
    title,
    englishTitle: trimToNull(anime.title_english),
    // Jikan's primary `title` is its default/romaji title; there is no
    // dedicated romaji field in the client's typed model.
    romajiTitle: title,
    nativeTitle: trimToNull(anime.title_japanese),
    synopsis: trimToNull(anime.synopsis),
    coverImageUrl: getCoverImageUrl(anime),
    // The current Jikan client type does not expose a banner image.
    bannerImageUrl: null,
    episodeCount: toNonNegativeInteger(anime.episodes),
    chapterCount: null,
    volumeCount: null,
    format: trimToNull(anime.type),
    status: trimToNull(anime.status),
    startDate: trimToNull(anime.aired?.from),
    endDate: trimToNull(anime.aired?.to),
    genres: getGenreNames(anime),
    season: trimToNull(anime.season),
    year: getReleaseYear(anime),
    sources: [
      {
        providerId: JIKAN_PROVIDER_ID,
        externalId,
        providerUrl,
      },
    ],
    externalIds: {
      [JIKAN_PROVIDER_ID]: externalId,
    },
    provenance: [
      {
        providerId: JIKAN_PROVIDER_ID,
        externalId,
        providerUrl,
        fetchedAt,
      },
    ],
  };
}

function createRawPayload(
  anime: JikanAnime,
  normalized: NormalizedMediaTitle,
  fetchedAt: string,
): ProviderRawPayload {
  const source = normalized.sources[0];

  return {
    providerId: JIKAN_PROVIDER_ID,
    externalId: source.externalId,
    providerUrl: source.providerUrl,
    fetchedAt,
    payload: anime,
  };
}

function getExternalId(malId: number): string | null {
  if (!Number.isSafeInteger(malId) || malId <= 0) {
    return null;
  }

  return String(malId);
}

function parsePositiveSafeInteger(value: string): number | null {
  const trimmed = value.trim();

  if (!/^[1-9]\d*$/.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);

  return Number.isSafeInteger(parsed) ? parsed : null;
}

function normalizeSearchLimit(limit: number): number {
  if (!Number.isFinite(limit)) {
    return JIKAN_SEARCH_RESULT_LIMIT;
  }

  return Math.min(
    JIKAN_SEARCH_RESULT_LIMIT,
    Math.max(1, Math.trunc(limit)),
  );
}

function trimToNull(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

function toNonNegativeInteger(
  value: number | null | undefined,
): number | null {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0
  ) {
    return null;
  }

  return value;
}

function getCoverImageUrl(anime: JikanAnime): string | null {
  return (
    anime.images?.webp?.large_image_url ??
    anime.images?.jpg?.large_image_url ??
    anime.images?.webp?.image_url ??
    anime.images?.jpg?.image_url ??
    null
  );
}

function getReleaseYear(anime: JikanAnime): number | null {
  const year = toNonNegativeInteger(anime.year);

  if (year !== null) {
    return year;
  }

  const from = anime.aired?.from;

  if (!from) {
    return null;
  }

  const parsed = new Date(from).getUTCFullYear();

  return Number.isInteger(parsed) ? parsed : null;
}

function getGenreNames(anime: JikanAnime): string[] {
  const genres: string[] = [];

  for (const genre of anime.genres ?? []) {
    const name = trimToNull(genre?.name);

    if (name !== null) {
      genres.push(name);
    }
  }

  return genres;
}

/**
 * Translate a Jikan client error into a `MediaProviderError`, except when the
 * caller cancelled the request. Cancellation is re-thrown unchanged so the
 * orchestrator can classify it as `aborted`/`timeout` instead of a provider
 * failure.
 */
function throwJikanError(error: unknown, signal: AbortSignal): never {
  const name = readErrorName(error);

  if (name === "AbortError") {
    if (signal.aborted) {
      throw error;
    }

    // The Jikan client aborted itself on its own timeout; the caller signal is
    // still live, so report it as a timeout rather than cancellation.
    throw new MediaProviderError("timeout", "The Jikan request timed out.");
  }

  if (name === "JikanRateLimitError") {
    throw new MediaProviderError(
      "rate_limited",
      "Jikan is rate limiting requests.",
    );
  }

  if (name === "JikanError") {
    const status = parseJikanHttpStatus(readErrorMessage(error));

    throw new MediaProviderError(
      mapJikanHttpStatus(status),
      `Jikan returned an HTTP ${status ?? "error"} response.`,
    );
  }

  if (isNetworkError(error)) {
    throw new MediaProviderError("network", "Jikan could not be reached.");
  }

  if (error instanceof SyntaxError) {
    throw new MediaProviderError(
      "invalid_response",
      "Jikan returned malformed JSON.",
    );
  }

  if (
    error instanceof Error &&
    error.message === "Jikan returned no anime details"
  ) {
    throw new MediaProviderError(
      "invalid_response",
      "Jikan returned no usable anime details.",
    );
  }

  if (error instanceof TypeError) {
    // Non-network type errors here mean the Jikan client could not read the
    // response body shape it expected.
    throw new MediaProviderError(
      "invalid_response",
      "Jikan returned an invalid response.",
    );
  }

  throw new MediaProviderError("unknown", "The Jikan request failed.");
}

function mapJikanHttpStatus(
  status: number | null,
): ProviderErrorCode {
  if (status === null) {
    return "unavailable";
  }

  if (status === 400 || status === 422) {
    return "invalid_request";
  }

  if (status === 401 || status === 403) {
    return "unauthorized";
  }

  if (status === 404) {
    return "not_found";
  }

  if (status === 408) {
    return "timeout";
  }

  if (status === 429) {
    return "rate_limited";
  }

  return "unavailable";
}

function parseJikanHttpStatus(message: string | null): number | null {
  if (!message) {
    return null;
  }

  const match = JIKAN_HTTP_STATUS_PATTERN.exec(message);

  if (!match) {
    return null;
  }

  const status = Number(match[1]);

  return Number.isInteger(status) ? status : null;
}

function isNetworkError(error: unknown): boolean {
  if (!(error instanceof TypeError)) {
    return false;
  }

  const message = readErrorMessage(error);

  if (!message) {
    return false;
  }

  const normalized = message.toLowerCase();

  return (
    normalized.includes("fetch failed") ||
    normalized.includes("network") ||
    normalized.includes("econn") ||
    normalized.includes("enotfound") ||
    normalized.includes("etimedout") ||
    normalized.includes("socket")
  );
}

function readErrorName(error: unknown): string | null {
  return readStringProperty(error, "name");
}

function readErrorMessage(error: unknown): string | null {
  return readStringProperty(error, "message");
}

function readStringProperty(
  target: unknown,
  key: "name" | "message",
): string | null {
  if (typeof target !== "object" || target === null) {
    return null;
  }

  try {
    const value = (target as Record<"name" | "message", unknown>)[key];

    return typeof value === "string" && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

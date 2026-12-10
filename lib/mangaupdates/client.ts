import { MediaProviderError } from "../media/providers/provider";

export const MANGAUPDATES_API_BASE_URL = "https://api.mangaupdates.com/v1";

/** Series types approved for Project Epsilon manga ingestion. */
export const MANGAUPDATES_SUPPORTED_TYPES = [
  "Manga",
  "Manhwa",
  "Manhua",
] as const;

export type MangaUpdatesSeriesType =
  (typeof MANGAUPDATES_SUPPORTED_TYPES)[number];

export type MangaUpdatesAuthor = {
  name: string;
  type: "Author" | "Artist";
  authorId: string | null;
  url: string | null;
};

export type MangaUpdatesPublisher = {
  name: string;
  type: string | null;
  url: string | null;
};

export type MangaUpdatesRelatedSeries = {
  relationType: string;
  relatedSeriesId: string;
  name: string | null;
  url: string | null;
};

/**
 * Curated, bounded subset of a MangaUpdates series record. Only fields this
 * project consumes are retained, validated, and bounded; the full upstream
 * payload is never stored by this client.
 */
export type MangaUpdatesSeriesRecord = {
  seriesId: string;
  title: string;
  url: string | null;
  description: string | null;
  imageOriginalUrl: string | null;
  imageThumbUrl: string | null;
  type: MangaUpdatesSeriesType;
  year: number | null;
  latestChapter: number | null;
  genres: string[];
  statusRaw: string | null;
  completed: boolean | null;
  licensed: boolean | null;
  bayesianRating: number | null;
  ratingVotes: number | null;
  lastUpdated: string | null;
  authors: MangaUpdatesAuthor[];
  publishers: MangaUpdatesPublisher[];
  categories: string[];
  associatedTitles: string[];
  relatedSeries: MangaUpdatesRelatedSeries[];
};

export type MangaUpdatesSearchOptions = {
  signal: AbortSignal;
  limit?: number;
};

export type MangaUpdatesDetailsOptions = {
  signal: AbortSignal;
};

const REQUEST_TIMEOUT_MS = 8_000;
const MIN_REQUEST_INTERVAL_MS = 600;
const MAX_PENDING_REQUESTS = 20;
/** Maximum wait we will honor for a `Retry-After` header before skipping the retry. */
const MAX_RETRY_WAIT_BUDGET_MS = 10_000;
const DEFAULT_RETRY_DELAY_MS = 1_000;
const SEARCH_CACHE_TTL_MS = 60_000;
const DETAILS_CACHE_TTL_MS = 15 * 60_000;
const SEARCH_RESULT_LIMIT = 25;
const DEFAULT_SEARCH_LIMIT = 12;
const MAX_CACHE_ENTRIES = 200;

const MAX_TITLE_LENGTH = 500;
const MAX_DESCRIPTION_LENGTH = 8_000;
const MAX_URL_LENGTH = 2_048;
const MAX_STATUS_LENGTH = 1_000;
const MAX_LIST_TEXT_LENGTH = 200;
const MAX_GENRES = 50;
const MAX_AUTHORS = 20;
const MAX_PUBLISHERS = 10;
const MAX_CATEGORIES = 50;
const MAX_ASSOCIATED_TITLES = 20;
const MAX_RELATED_SERIES = 10;

const USER_AGENT = "Project Epsilon/1.0";

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

type FetchFailure = {
  error: MediaProviderError;
  retryable: boolean;
  retryAfterMs: number | null;
};

class FetchFailureError extends Error {
  readonly failure: FetchFailure;

  constructor(failure: FetchFailure) {
    super(failure.error.message);
    this.name = "FetchFailureError";
    this.failure = failure;
  }
}

const searchCache = new Map<string, CacheEntry<MangaUpdatesSeriesRecord[]>>();
const detailsCache = new Map<string, CacheEntry<MangaUpdatesSeriesRecord>>();

type InFlight<T> = {
  promise: Promise<T>;
  controller: AbortController;
  waiters: number;
  settled: boolean;
};

const searchInFlight = new Map<string, InFlight<MangaUpdatesSeriesRecord[]>>();
const detailsInFlight = new Map<
  string,
  InFlight<MangaUpdatesSeriesRecord | null>
>();

/**
 * Serialized request queue enforcing a minimum spacing between request
 * starts, per MangaUpdates' acceptable-use policy. This only coordinates
 * within a single server process; it cannot coordinate across serverless
 * instances. Queue depth is bounded; excess requests fail fast as
 * `unavailable` instead of accumulating behind the serialized queue.
 */
let requestQueue: Promise<void> = Promise.resolve();
let lastRequestStartedAt = 0;
let pendingRequestCount = 0;

export async function searchMangaUpdatesSeries(
  query: string,
  options: MangaUpdatesSearchOptions,
): Promise<MangaUpdatesSeriesRecord[]> {
  throwIfAborted(options.signal);

  const trimmedQuery = query.trim();
  if (trimmedQuery.length === 0) {
    return [];
  }

  const limit = normalizeSearchLimit(options.limit);
  const cacheKey = JSON.stringify([
    "search",
    trimmedQuery,
    "title",
    MANGAUPDATES_SUPPORTED_TYPES,
    1,
    limit,
  ]);

  const cached = readCache(searchCache, cacheKey);
  if (cached !== null) {
    throwIfAborted(options.signal);
    return cloneRecords(cached);
  }

  const entry = createInFlight(searchInFlight, cacheKey, async (signal) => {
    const records = await scheduleRequest(async () => {
      const payload = await fetchJsonWithRetry(
        `${MANGAUPDATES_API_BASE_URL}/series/search`,
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
          },
          body: JSON.stringify({
            search: trimmedQuery,
            stype: "title",
            type: [...MANGAUPDATES_SUPPORTED_TYPES],
            page: 1,
            perpage: limit,
          }),
        },
        signal,
      );

      return parseSearchBody(payload, limit);
    }, signal);

    writeCache(
      searchCache,
      cacheKey,
      cloneRecords(records),
      SEARCH_CACHE_TTL_MS,
    );
    return records;
  });

  return awaitInFlight(entry, options.signal, cloneRecords);
}

export async function getMangaUpdatesSeriesById(
  externalId: string,
  options: MangaUpdatesDetailsOptions,
): Promise<MangaUpdatesSeriesRecord | null> {
  const seriesId = parsePositiveSafeInteger(externalId);
  if (seriesId === null) {
    throw new MediaProviderError(
      "invalid_request",
      "The supplied MangaUpdates series id is invalid.",
    );
  }

  throwIfAborted(options.signal);

  const cacheKey = JSON.stringify(["details", seriesId]);
  const cached = readCache(detailsCache, cacheKey);
  if (cached !== null) {
    throwIfAborted(options.signal);
    return cloneRecord(cached);
  }

  const entry = createInFlight(detailsInFlight, cacheKey, async (signal) => {
    const record = await scheduleRequest(async () => {
      const payload = await fetchJsonWithRetry(
        `${MANGAUPDATES_API_BASE_URL}/series/${encodeURIComponent(seriesId)}`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            "User-Agent": USER_AGENT,
          },
        },
        signal,
      );

      const parsed = parseSeriesRecord(payload);
      if (parsed === "unsupported") {
        return null;
      }
      if (parsed === "invalid") {
        throw new MediaProviderError(
          "invalid_response",
          "MangaUpdates returned an invalid series response.",
        );
      }
      return parsed;
    }, signal);

    if (record !== null) {
      writeCache(
        detailsCache,
        cacheKey,
        cloneRecord(record),
        DETAILS_CACHE_TTL_MS,
      );
    }
    return record;
  });

  return awaitInFlight(entry, options.signal, (record) =>
    record === null ? null : cloneRecord(record),
  );
}

function createInFlight<T>(
  registry: Map<string, InFlight<T>>,
  key: string,
  factory: (signal: AbortSignal) => Promise<T>,
): InFlight<T> {
  const existing = registry.get(key);
  if (existing && !existing.settled) {
    return existing;
  }

  const controller = new AbortController();
  const entry: InFlight<T> = {
    controller,
    waiters: 0,
    settled: false,
    promise: undefined as unknown as Promise<T>,
  };
  const promise = (async (): Promise<T> => {
    try {
      return await factory(controller.signal);
    } finally {
      entry.settled = true;
      if (registry.get(key) === entry) {
        registry.delete(key);
      }
    }
  })();
  // Callers attach their own handlers via awaitInFlight; this only guards
  // against an unhandled rejection if every waiter aborts first.
  void promise.catch(() => undefined);
  entry.promise = promise;

  registry.set(key, entry);
  return entry;
}

async function awaitInFlight<T>(
  entry: InFlight<T>,
  signal: AbortSignal,
  clone: (value: T) => T,
): Promise<T> {
  throwIfAborted(signal);
  entry.waiters += 1;
  try {
    return clone(await raceWithAbort(entry.promise, signal));
  } finally {
    entry.waiters -= 1;
    if (entry.waiters <= 0 && !entry.settled) {
      // Last waiter left: promptly cancel the shared queued/fetching task.
      entry.controller.abort();
    }
  }
}

function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(abortReason(signal));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(abortReason(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw abortReason(signal);
  }
}

function scheduleRequest<T>(
  task: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  throwIfAborted(signal);

  if (pendingRequestCount >= MAX_PENDING_REQUESTS) {
    throw new MediaProviderError(
      "unavailable",
      "MangaUpdates request queue is full.",
    );
  }

  pendingRequestCount += 1;
  const run = requestQueue.then(async (): Promise<T> => {
    try {
      // Aborted while queued: reject without consuming a spacing slot.
      throwIfAborted(signal);
      await waitForSpacing(0, signal);
      return await task();
    } finally {
      pendingRequestCount -= 1;
    }
  });

  requestQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Waits until at least `MIN_REQUEST_INTERVAL_MS` has elapsed since the last
 * network request started (and at least `minimumDelayMs`), then stamps the
 * start time for the attempt that is about to run. Aborting during the wait
 * rejects without stamping, so cancelled work consumes no spacing slot.
 */
async function waitForSpacing(
  minimumDelayMs: number,
  signal: AbortSignal,
): Promise<void> {
  throwIfAborted(signal);
  const remainingMs =
    lastRequestStartedAt > 0
      ? MIN_REQUEST_INTERVAL_MS - (Date.now() - lastRequestStartedAt)
      : 0;
  const waitMs = Math.max(minimumDelayMs, remainingMs, 0);
  if (waitMs > 0) {
    await delay(waitMs, signal);
  }
  throwIfAborted(signal);
  lastRequestStartedAt = Date.now();
}

async function fetchJsonWithRetry(
  url: string,
  init: RequestInit,
  callerSignal: AbortSignal,
): Promise<unknown> {
  for (let attempt = 0; attempt <= 1; attempt += 1) {
    try {
      return await fetchJsonOnce(url, init, callerSignal);
    } catch (error) {
      if (isAbortError(error) && callerSignal.aborted) {
        throw error;
      }

      if (error instanceof FetchFailureError) {
        const { failure } = error;
        if (attempt === 0 && failure.retryable) {
          // Never retry earlier than a valid Retry-After. If honoring it
          // exceeds the retry wait budget, skip the retry entirely.
          if (
            failure.retryAfterMs !== null &&
            failure.retryAfterMs > MAX_RETRY_WAIT_BUDGET_MS
          ) {
            throw failure.error;
          }
          // Enforces spacing for the retry attempt start and stamps it.
          await waitForSpacing(
            failure.retryAfterMs ?? DEFAULT_RETRY_DELAY_MS,
            callerSignal,
          );
          continue;
        }
        throw failure.error;
      }

      throw error;
    }
  }

  throw new MediaProviderError("unknown", "The MangaUpdates request failed.");
}

async function fetchJsonOnce(
  url: string,
  init: RequestInit,
  callerSignal: AbortSignal,
): Promise<unknown> {
  const controller = new AbortController();
  let timedOut = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  let callerAbortHandler: (() => void) | undefined;

  const abortFromCaller = () => {
    controller.abort();
  };

  if (callerSignal.aborted) {
    controller.abort();
  } else {
    callerAbortHandler = abortFromCaller;
    callerSignal.addEventListener("abort", callerAbortHandler, {
      once: true,
    });
  }

  if (!controller.signal.aborted) {
    timeoutHandle = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
  }

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });

    if (!response.ok) {
      throw new FetchFailureError({
        error: new MediaProviderError(
          mapHttpStatus(response.status),
          `MangaUpdates returned an HTTP ${response.status} response.`,
          parseRetryAfterSeconds(response.headers.get("Retry-After")),
        ),
        retryable: response.status === 429 || response.status >= 500,
        retryAfterMs: retryDelayFromHeader(
          response.headers.get("Retry-After"),
        ),
      });
    }

    try {
      return (await response.json()) as unknown;
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new MediaProviderError(
          "invalid_response",
          "MangaUpdates returned malformed JSON.",
        );
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof FetchFailureError || error instanceof MediaProviderError) {
      throw error;
    }

    if (isAbortError(error)) {
      if (callerSignal.aborted) {
        // Preserve caller cancellation unchanged.
        throw error;
      }
      // The caller signal is still live: our own timer fired.
      throw new MediaProviderError(
        "timeout",
        "The MangaUpdates request timed out.",
      );
    }

    if (timedOut) {
      throw new MediaProviderError(
        "timeout",
        "The MangaUpdates request timed out.",
      );
    }

    if (isNetworkError(error)) {
      throw new MediaProviderError(
        "network",
        "MangaUpdates could not be reached.",
      );
    }

    if (error instanceof TypeError) {
      throw new MediaProviderError(
        "invalid_response",
        "MangaUpdates returned an invalid response.",
      );
    }

    throw new MediaProviderError("unknown", "The MangaUpdates request failed.");
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
    if (callerSignal && callerAbortHandler) {
      callerSignal.removeEventListener("abort", callerAbortHandler);
    }
  }
}

function parseSearchBody(
  payload: unknown,
  limit: number,
): MangaUpdatesSeriesRecord[] {
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    throw new MediaProviderError(
      "invalid_response",
      "MangaUpdates returned an invalid search response.",
    );
  }

  const records: MangaUpdatesSeriesRecord[] = [];
  for (const entry of payload.results) {
    if (!isRecord(entry)) {
      continue;
    }
    const parsed = parseSeriesRecord(entry.record);
    if (parsed === "unsupported" || parsed === "invalid") {
      continue;
    }
    records.push(parsed);
    // The documented `perpage` parameter was observed to be ignored, so
    // slicing to the requested limit happens here regardless.
    if (records.length >= limit) {
      break;
    }
  }

  return records;
}

type ParsedSeriesRecord =
  | MangaUpdatesSeriesRecord
  | "unsupported"
  | "invalid";

function parseSeriesRecord(candidate: unknown): ParsedSeriesRecord {
  if (!isRecord(candidate)) {
    return "invalid";
  }

  const seriesId = readSeriesId(candidate.series_id);
  const title = readBoundedString(candidate.title, MAX_TITLE_LENGTH);

  if (seriesId === null || title === null) {
    return "invalid";
  }

  const type = readSupportedType(candidate.type);
  if (type === null) {
    // Includes known-but-unsupported types (e.g. "Novel"); never coerced.
    return "unsupported";
  }

  const image = isRecord(candidate.image) ? candidate.image : null;
  const imageUrl = isRecord(image?.url) ? image.url : null;

  return {
    seriesId,
    title,
    url: parseHttpsUrl(candidate.url),
    description: readBoundedString(
      candidate.description,
      MAX_DESCRIPTION_LENGTH,
    ),
    imageOriginalUrl: parseHttpsUrl(imageUrl?.original),
    imageThumbUrl: parseHttpsUrl(imageUrl?.thumb),
    type,
    year: parseStrictYear(candidate.year),
    latestChapter: readNonNegativeSafeInteger(candidate.latest_chapter),
    genres: readGenres(candidate.genres),
    statusRaw: readBoundedString(candidate.status, MAX_STATUS_LENGTH),
    completed: readBoolean(candidate.completed),
    licensed: readBoolean(candidate.licensed),
    bayesianRating: readFiniteNumber(candidate.bayesian_rating),
    ratingVotes: readNonNegativeSafeInteger(candidate.rating_votes),
    lastUpdated: readLastUpdated(candidate.last_updated),
    authors: readAuthors(candidate.authors),
    publishers: readPublishers(candidate.publishers),
    categories: readCategories(candidate.categories),
    associatedTitles: readAssociatedTitles(candidate.associated),
    relatedSeries: readRelatedSeries(candidate.related_series),
  };
}

function readSupportedType(value: unknown): MangaUpdatesSeriesType | null {
  if (typeof value !== "string") {
    return null;
  }
  return (MANGAUPDATES_SUPPORTED_TYPES as readonly string[]).includes(value)
    ? (value as MangaUpdatesSeriesType)
    : null;
}

function readSeriesId(value: unknown): string | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  }
  if (typeof value === "string") {
    return parsePositiveSafeInteger(value);
  }
  return null;
}

function parsePositiveSafeInteger(value: string): string | null {
  const trimmed = value.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return null;
  }
  return Number.isSafeInteger(Number(trimmed)) ? trimmed : null;
}

function parseStrictYear(value: unknown): number | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return /^\d{4}$/.test(trimmed) ? Number.parseInt(trimmed, 10) : null;
}

function readNonNegativeSafeInteger(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : null;
}

function readFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function readGenres(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const genres: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (genres.length >= MAX_GENRES) {
      break;
    }
    if (!isRecord(entry)) {
      continue;
    }
    const genre = readBoundedString(entry.genre, MAX_LIST_TEXT_LENGTH);
    if (genre === null) {
      continue;
    }
    const key = genre.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      genres.push(genre);
    }
  }
  return genres;
}

function readAuthors(value: unknown): MangaUpdatesAuthor[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const authors: MangaUpdatesAuthor[] = [];
  for (const entry of value) {
    if (authors.length >= MAX_AUTHORS || !isRecord(entry)) {
      continue;
    }
    const name = readBoundedString(entry.name, MAX_LIST_TEXT_LENGTH);
    const type = entry.type === "Author" || entry.type === "Artist"
      ? entry.type
      : null;
    if (name === null || type === null) {
      continue;
    }
    authors.push({
      name,
      type,
      authorId: readSeriesId(entry.author_id),
      url: parseHttpsUrl(entry.url),
    });
  }
  return authors;
}

function readPublishers(value: unknown): MangaUpdatesPublisher[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const publishers: MangaUpdatesPublisher[] = [];
  for (const entry of value) {
    if (publishers.length >= MAX_PUBLISHERS || !isRecord(entry)) {
      continue;
    }
    const name = readBoundedString(
      entry.publisher_name,
      MAX_LIST_TEXT_LENGTH,
    );
    if (name === null) {
      continue;
    }
    publishers.push({
      name,
      type: readBoundedString(entry.type, MAX_LIST_TEXT_LENGTH),
      url: parseHttpsUrl(entry.url),
    });
  }
  return publishers;
}

function readCategories(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const categories: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (categories.length >= MAX_CATEGORIES) {
      break;
    }
    if (!isRecord(entry)) {
      continue;
    }
    const category = readBoundedString(
      entry.category,
      MAX_LIST_TEXT_LENGTH,
    );
    if (category === null) {
      continue;
    }
    const key = category.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      categories.push(category);
    }
  }
  return categories;
}

function readAssociatedTitles(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const titles: string[] = [];
  for (const entry of value) {
    if (titles.length >= MAX_ASSOCIATED_TITLES || !isRecord(entry)) {
      continue;
    }
    const title = readBoundedString(entry.title, MAX_LIST_TEXT_LENGTH);
    if (title !== null) {
      titles.push(title);
    }
  }
  return titles;
}

function readRelatedSeries(value: unknown): MangaUpdatesRelatedSeries[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const related: MangaUpdatesRelatedSeries[] = [];
  for (const entry of value) {
    if (related.length >= MAX_RELATED_SERIES || !isRecord(entry)) {
      continue;
    }
    const relatedSeriesId = readSeriesId(entry.related_series_id);
    const relationType = readBoundedString(
      entry.relation_type,
      MAX_LIST_TEXT_LENGTH,
    );
    if (relatedSeriesId === null || relationType === null) {
      continue;
    }
    related.push({
      relationType,
      relatedSeriesId,
      name: readBoundedString(
        entry.related_series_name,
        MAX_LIST_TEXT_LENGTH,
      ),
      url: parseHttpsUrl(entry.related_series_url),
    });
  }
  return related;
}

function readLastUpdated(value: unknown): string | null {
  if (!isRecord(value)) {
    return null;
  }
  return readBoundedString(value.as_rfc3339, MAX_LIST_TEXT_LENGTH);
}

function parseHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" || url.username || url.password) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function readBoundedString(
  value: unknown,
  maxLength: number,
): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.slice(0, maxLength);
}

function normalizeSearchLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_SEARCH_LIMIT;
  }
  return Math.min(
    SEARCH_RESULT_LIMIT,
    Math.max(1, Math.trunc(limit)),
  );
}

function mapHttpStatus(status: number): MediaProviderError["code"] {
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

function parseRetryAfterSeconds(header: string | null): number | null {
  if (header === null) {
    return null;
  }
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isSafeInteger(seconds)
      ? Math.min(seconds, 3600)
      : null;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const seconds = Math.ceil((dateMs - Date.now()) / 1000);
    return Math.max(0, Math.min(seconds, 3600));
  }
  return null;
}

function retryDelayFromHeader(header: string | null): number | null {
  const seconds = parseRetryAfterSeconds(header);
  if (seconds === null) {
    return null;
  }
  // Returned uncapped so fetchJsonWithRetry can compare it against the
  // retry wait budget and skip the retry instead of firing too early.
  return seconds * 1000;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function abortReason(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) {
    return signal.reason;
  }
  return new DOMException("The operation was aborted.", "AbortError");
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

function isNetworkError(error: unknown): boolean {
  if (!(error instanceof TypeError)) {
    return false;
  }
  const message = error.message.toLowerCase();
  return (
    message.includes("fetch failed") ||
    message.includes("network") ||
    message.includes("econn") ||
    message.includes("enotfound") ||
    message.includes("etimedout") ||
    message.includes("socket")
  );
}

function readCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
): T | null {
  const entry = cache.get(key);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function writeCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttlMs: number,
): void {
  if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(key)) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function cloneRecords(
  records: MangaUpdatesSeriesRecord[],
): MangaUpdatesSeriesRecord[] {
  return JSON.parse(JSON.stringify(records)) as MangaUpdatesSeriesRecord[];
}

function cloneRecord(
  record: MangaUpdatesSeriesRecord,
): MangaUpdatesSeriesRecord {
  return JSON.parse(JSON.stringify(record)) as MangaUpdatesSeriesRecord;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

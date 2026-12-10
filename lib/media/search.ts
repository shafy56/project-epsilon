import "server-only";

import type {
  MediaProviderDiagnostic,
  MediaSearchOutcome,
  MediaSearchResponse,
  MediaSearchResult,
  MediaSearchServerResponse,
  MediaType,
  NormalizedMediaTitle,
  ProviderErrorCode,
  ProviderErrorInfo,
  ProviderProvenance,
  ProviderRawPayload,
  ProviderRef,
  ProviderStatus,
} from "./types";
import {
  MediaProviderError,
  type MediaProvider,
  type ProviderCapabilities,
  type ProviderSearchInput,
} from "./providers/provider";
import { mergeMediaResults } from "./merge";

export const DEFAULT_SEARCH_LIMIT = 12;
export const DEFAULT_PROVIDER_TIMEOUT_MS = 8_000;

const MAX_SEARCH_LIMIT = 50;

const PROVIDER_ERROR_CODES: readonly ProviderErrorCode[] = [
  "timeout",
  "aborted",
  "network",
  "invalid_request",
  "unauthorized",
  "rate_limited",
  "not_found",
  "invalid_response",
  "unavailable",
  "unknown",
];

const TIMEOUT_SENTINEL = Symbol("media-provider-timeout");
const PARENT_ABORT_SENTINEL = Symbol("media-provider-parent-abort");
const INVALID = Symbol("media-invalid-value");

type Invalid = typeof INVALID;

export type MediaSearchRequest = {
  query: string;
  mediaType: MediaType;
  /** Only the providers passed here are queried. */
  providers: readonly MediaProvider[];
  limit?: number;
  timeoutMs?: number;
  /** Optional caller cancellation, combined with the per-provider timeout. */
  signal?: AbortSignal;
};

type ProviderRun = {
  results: MediaSearchResult[];
  raw: ProviderRawPayload[];
  status: ProviderStatus;
  diagnostic: MediaProviderDiagnostic | null;
};

type ProviderConfig = {
  id: string;
  capabilities: ProviderCapabilities;
  search: MediaProvider["search"];
};

type ProviderConfigResult =
  | { ok: true; config: ProviderConfig }
  | { ok: false; id: string; internalMessage: string };

type RunProviderOptions = {
  query: string;
  mediaType: MediaType;
  limit: number;
  timeoutMs: number;
  signal: AbortSignal | undefined;
};

type ValidatedProviderSearchOutput = {
  results: MediaSearchResult[];
  raw: ProviderRawPayload[];
  warnings: string[];
};

type ValidationResult =
  | { ok: true; value: ValidatedProviderSearchOutput }
  | { ok: false; internalMessage: string };

/**
 * Search every capable provider in parallel.
 *
 * A provider failure is recorded in `statuses` and never rejects the aggregate.
 * The result carries a `success`, `partial`, or `failure` outcome so callers can
 * distinguish an empty catalogue from an outage.
 *
 * This response is server-only because it carries `rawProviderData` and
 * `internalDiagnostics`. Convert it with `toClientMediaSearchResponse` before
 * sending anything to the browser.
 */
export async function searchMedia(
  request: MediaSearchRequest,
): Promise<MediaSearchServerResponse> {
  const query = typeof request?.query === "string" ? request.query.trim() : "";
  // Array.from() materializes sparse arrays so holes become explicit
  // `undefined` entries that are isolated by runProvider instead of being
  // skipped by Array.prototype.map.
  const providers = Array.isArray(request?.providers)
    ? Array.from(request.providers)
    : [];
  const limit = normalizeLimit(request?.limit);
  const timeoutMs = normalizeTimeout(request?.timeoutMs);
  const mediaType = request?.mediaType;

  if (!isMediaType(mediaType)) {
    return createInvalidMediaTypeResponse();
  }

  if (providers.length === 0) {
    return {
      outcome: "failure",
      results: [],
      statuses: [],
      rawProviderData: [],
      internalDiagnostics: [],
    };
  }

  if (!query) {
    return {
      outcome: "success",
      results: [],
      statuses: providers.map((provider, index) => ({
        providerId: readProviderId(provider, index),
        status: "skipped",
        reason: "empty_query",
        durationMs: 0,
      })),
      rawProviderData: [],
      internalDiagnostics: [],
    };
  }

  const options: RunProviderOptions = {
    query,
    mediaType,
    limit,
    timeoutMs,
    signal: request?.signal,
  };

  const settled = await Promise.allSettled(
    providers.map((provider, index) => runProvider(provider, index, options)),
  );

  const runs = settled.map((result, index) => {
    const providerId = readProviderId(providers[index], index);

    if (result.status === "fulfilled") {
      if (isProviderRun(result.value)) {
        return result.value;
      }

      return createErrorRun(
        providerId,
        "unknown",
        safeErrorMessage("unknown"),
        0,
        "Provider run returned an invalid result.",
      );
    }

    return createErrorRun(
      providerId,
      "unknown",
      "Provider configuration is invalid.",
      0,
      describeUnexpectedError(result.reason),
    );
  });

  const statuses = runs.map((run) => run.status);
  const attempted = statuses.filter((status) => status.status !== "skipped");
  const successes = attempted.filter((status) => status.status === "success");

  let outcome: MediaSearchOutcome;

  if (attempted.length === 0) {
    // Every configured provider was skipped (for example, none supports the
    // requested media type). There was no outage, so a configured provider list
    // yields an empty success. An empty provider list remains a failure.
    outcome = statuses.length === 0 ? "failure" : "success";
  } else if (successes.length === 0) {
    outcome = "failure";
  } else if (successes.length === attempted.length) {
    outcome = "success";
  } else {
    outcome = "partial";
  }

  const internalDiagnostics = runs.flatMap((run) =>
    run.diagnostic ? [run.diagnostic] : [],
  );
  const allResults = runs.flatMap((run) => run.results);

  let results: MediaSearchResult[];

  try {
    results = mergeMediaResults(allResults);
  } catch (error) {
    // Validation should make this unreachable, but returning the validated
    // (unmerged) results is safer than rejecting the whole search.
    results = allResults;
    internalDiagnostics.push({
      providerId: "orchestrator",
      code: "unknown",
      message: `Merging provider results failed; returning unmerged results. ${describeUnexpectedError(error)}`,
      retryAfterSeconds: null,
    });
  }

  return {
    outcome,
    results,
    statuses,
    rawProviderData: runs.flatMap((run) => run.raw),
    internalDiagnostics,
  };
}

/**
 * Produce the only response shape that is safe to send to the browser.
 *
 * Raw provider payloads and server diagnostics are intentionally dropped.
 */
export function toClientMediaSearchResponse(
  response: MediaSearchServerResponse,
): MediaSearchResponse {
  return {
    outcome: response.outcome,
    results: response.results,
    statuses: response.statuses,
  };
}

async function runProvider(
  provider: unknown,
  index: number,
  options: RunProviderOptions,
): Promise<ProviderRun> {
  const configResult = readProviderConfig(provider, index);

  if (!configResult.ok) {
    return createErrorRun(
      configResult.id,
      "unknown",
      "Provider configuration is invalid.",
      0,
      configResult.internalMessage,
    );
  }

  const { config } = configResult;

  if (!config.capabilities[options.mediaType]) {
    return {
      results: [],
      raw: [],
      status: {
        providerId: config.id,
        status: "skipped",
        reason: "unsupported_media_type",
        durationMs: 0,
      },
      diagnostic: null,
    };
  }

  const controller = new AbortController();
  const startedAt = Date.now();
  let timedOut = false;
  let parentAborted = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  let rejectParentAbort: ((reason: unknown) => void) | undefined;

  const parentAbortPromise = new Promise<never>((_, reject) => {
    rejectParentAbort = reject;
  });

  // Attach a handler immediately so an early parent abort can never surface as
  // an unhandled rejection before the race below is created.
  void parentAbortPromise.catch(() => {});

  const abortFromParent = () => {
    if (parentAborted) {
      return;
    }

    parentAborted = true;
    controller.abort();
    rejectParentAbort?.(PARENT_ABORT_SENTINEL);
  };

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(TIMEOUT_SENTINEL);
    }, options.timeoutMs);
  });

  // The timeout promise also needs a handler for the case where another race
  // branch settles first and the timer rejects before `finally` clears it.
  void timeoutPromise.catch(() => {});

  try {
    if (options.signal?.aborted) {
      abortFromParent();
      throw PARENT_ABORT_SENTINEL;
    }

    options.signal?.addEventListener("abort", abortFromParent, {
      once: true,
    });

    const providerPromise = (async () =>
      config.search.call(provider, {
        query: options.query,
        mediaType: options.mediaType,
        limit: options.limit,
        signal: controller.signal,
      } satisfies ProviderSearchInput))();

    // A non-cooperative provider may settle long after its timeout. Promise.race
    // handles that rejection, and this extra handler guarantees no unhandled
    // rejection regardless of race internals.
    void providerPromise.catch(() => {});

    const output: unknown = await Promise.race([
      providerPromise,
      timeoutPromise,
      parentAbortPromise,
    ]);

    const validated = validateProviderSearchOutput(
      output,
      options.mediaType,
    );

    if (!validated.ok) {
      return createErrorRun(
        config.id,
        "invalid_response",
        "The provider returned an invalid response.",
        Date.now() - startedAt,
        validated.internalMessage,
      );
    }

    return {
      results: validated.value.results,
      raw: validated.value.raw,
      status: {
        providerId: config.id,
        status: "success",
        resultCount: validated.value.results.length,
        durationMs: Date.now() - startedAt,
        ...(validated.value.warnings.length > 0
          ? { warnings: validated.value.warnings }
          : {}),
      },
      diagnostic: null,
    };
  } catch (error) {
    try {
      const classification = toProviderError(
        config.id,
        error,
        timedOut,
        parentAborted || options.signal?.aborted === true,
      );

      return {
        results: [],
        raw: [],
        status: {
          providerId: config.id,
          status: "error",
          error: classification.info,
          durationMs: Date.now() - startedAt,
        },
        diagnostic: classification.internal,
      };
    } catch (classificationError) {
      // Error handling must never reject the aggregate while handling another
      // provider failure.
      return createErrorRun(
        config.id,
        "unknown",
        safeErrorMessage("unknown"),
        Date.now() - startedAt,
        describeUnexpectedError(classificationError),
      );
    }
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }

    rejectParentAbort = undefined;
    options.signal?.removeEventListener("abort", abortFromParent);
  }
}

function readProviderConfig(
  provider: unknown,
  index: number,
): ProviderConfigResult {
  const fallbackId = `provider-${index + 1}`;

  let id: unknown;

  try {
    id = isRecord(provider) ? provider.id : undefined;
  } catch {
    return {
      ok: false,
      id: fallbackId,
      internalMessage: "Provider id could not be read.",
    };
  }

  if (typeof id !== "string" || !id.trim()) {
    return {
      ok: false,
      id: fallbackId,
      internalMessage: "Provider id is missing or invalid.",
    };
  }

  let capabilities: unknown;

  try {
    capabilities = isRecord(provider) ? provider.capabilities : undefined;
  } catch {
    return {
      ok: false,
      id,
      internalMessage: "Provider capabilities could not be read.",
    };
  }

  if (!isProviderCapabilities(capabilities)) {
    return {
      ok: false,
      id,
      internalMessage: "Provider capabilities are missing or invalid.",
    };
  }

  let search: unknown;

  try {
    search = isRecord(provider) ? provider.search : undefined;
  } catch {
    return {
      ok: false,
      id,
      internalMessage: "Provider search method could not be read.",
    };
  }

  if (typeof search !== "function") {
    return {
      ok: false,
      id,
      internalMessage: "Provider search method is missing or invalid.",
    };
  }

  return {
    ok: true,
    config: {
      id,
      capabilities,
      search: search as MediaProvider["search"],
    },
  };
}

function readProviderId(provider: unknown, index: number): string {
  const fallbackId = `provider-${index + 1}`;

  try {
    const id = isRecord(provider) ? provider.id : undefined;
    return typeof id === "string" && id.trim() ? id : fallbackId;
  } catch {
    return fallbackId;
  }
}

function isProviderCapabilities(
  value: unknown,
): value is ProviderCapabilities {
  return (
    isRecord(value) &&
    typeof value.anime === "boolean" &&
    typeof value.manga === "boolean" &&
    typeof value.details === "boolean"
  );
}

function createErrorRun(
  providerId: string,
  code: ProviderErrorCode,
  clientMessage: string,
  durationMs: number,
  internalMessage: string,
  retryAfterSeconds: number | null = null,
): ProviderRun {
  return {
    results: [],
    raw: [],
    status: {
      providerId,
      status: "error",
      error: {
        providerId,
        code,
        message: clientMessage,
        retryAfterSeconds,
      },
      durationMs,
    },
    diagnostic: {
      providerId,
      code,
      message: internalMessage,
      retryAfterSeconds,
    },
  };
}

function createInvalidMediaTypeResponse(): MediaSearchServerResponse {
  const providerId = "orchestrator";

  return {
    outcome: "failure",
    results: [],
    statuses: [
      {
        providerId,
        status: "error",
        error: {
          providerId,
          code: "invalid_request",
          message: "The requested media type is invalid.",
          retryAfterSeconds: null,
        },
        durationMs: 0,
      },
    ],
    rawProviderData: [],
    internalDiagnostics: [
      {
        providerId,
        code: "invalid_request",
        message: 'mediaType must be either "anime" or "manga".',
        retryAfterSeconds: null,
      },
    ],
  };
}

function isProviderRun(value: unknown): value is ProviderRun {
  return (
    isRecord(value) &&
    Array.isArray(value.results) &&
    Array.isArray(value.raw) &&
    isRecord(value.status) &&
    (value.status.status === "success" ||
      value.status.status === "error" ||
      value.status.status === "skipped")
  );
}

function toProviderError(
  providerId: string,
  error: unknown,
  timedOut: boolean,
  parentAborted: boolean,
): { info: ProviderErrorInfo; internal: MediaProviderDiagnostic } {
  let code: ProviderErrorCode;
  let retryAfterSeconds: number | null = null;
  let internalMessage: string;

  if (parentAborted) {
    code = "aborted";
    internalMessage = "Provider search was cancelled by the caller.";
  } else if (timedOut) {
    code = "timeout";
    internalMessage = "Provider search exceeded its timeout.";
  } else if (error instanceof MediaProviderError) {
    const rawCode = safeRead(error, "code");
    code = isProviderErrorCode(rawCode) ? rawCode : "unknown";
    retryAfterSeconds = normalizeRetryAfterSeconds(
      safeRead(error, "retryAfterSeconds"),
    );
    internalMessage = readErrorMessage(error) ?? "Provider reported an error.";
  } else if (isAbortError(error)) {
    code = "aborted";
    internalMessage = "Provider search was aborted.";
  } else if (isNetworkError(error)) {
    code = "network";
    internalMessage = readErrorMessage(error) ?? "Provider network failure.";
  } else if (error instanceof Error) {
    code = "unknown";
    internalMessage =
      readErrorMessage(error) ??
      readErrorName(error) ??
      "Provider search failed.";
  } else {
    code = "unknown";
    internalMessage = "Provider search failed with a non-Error value.";
  }

  return {
    info: {
      providerId,
      code,
      message: safeErrorMessage(code),
      retryAfterSeconds,
    },
    internal: {
      providerId,
      code,
      message: internalMessage,
      retryAfterSeconds,
    },
  };
}

function isAbortError(error: unknown): boolean {
  return readErrorName(error) === "AbortError";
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

function isProviderErrorCode(value: unknown): value is ProviderErrorCode {
  return (
    typeof value === "string" &&
    (PROVIDER_ERROR_CODES as readonly string[]).includes(value)
  );
}

function normalizeRetryAfterSeconds(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }

  return value;
}

function isMediaType(value: unknown): value is MediaType {
  return value === "anime" || value === "manga";
}

/**
 * Read a property without letting a throwing getter escape. Only string
 * properties are exposed; arbitrary error objects are never serialized.
 */
function safeRead(target: unknown, key: string): unknown {
  try {
    if (typeof target !== "object" || target === null) {
      return undefined;
    }

    return (target as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

function readErrorString(target: unknown, key: string): string | null {
  const value = safeRead(target, key);

  return typeof value === "string" && value ? value : null;
}

function readErrorMessage(target: unknown): string | null {
  return readErrorString(target, "message");
}

function readErrorName(target: unknown): string | null {
  return readErrorString(target, "name");
}

function safeErrorMessage(code: ProviderErrorCode): string {
  switch (code) {
    case "timeout":
      return "The provider did not respond in time.";
    case "aborted":
      return "The provider search was cancelled.";
    case "network":
      return "The provider could not be reached.";
    case "invalid_request":
      return "The provider rejected the search request.";
    case "unauthorized":
      return "The provider rejected the credentials.";
    case "rate_limited":
      return "The provider is rate limiting requests.";
    case "not_found":
      return "The provider did not find the requested title.";
    case "invalid_response":
      return "The provider returned an invalid response.";
    case "unavailable":
      return "The provider is temporarily unavailable.";
    case "unknown":
    default:
      return "The provider search failed.";
  }
}

function describeUnexpectedError(error: unknown): string {
  try {
    if (error instanceof Error) {
      return (
        readErrorMessage(error) ??
        readErrorName(error) ??
        "Unexpected error."
      );
    }

    return "Unexpected non-Error failure.";
  } catch {
    return "Unexpected error.";
  }
}

function validateProviderSearchOutput(
  output: unknown,
  expectedMediaType: MediaType,
): ValidationResult {
  if (!isRecord(output)) {
    return {
      ok: false,
      internalMessage: "Provider search did not return an object.",
    };
  }

  if (!Array.isArray(output.results)) {
    return {
      ok: false,
      internalMessage: "Provider search results are not an array.",
    };
  }

  if (!Array.isArray(output.raw)) {
    return {
      ok: false,
      internalMessage: "Provider raw payloads are not an array.",
    };
  }

  const results: MediaSearchResult[] = [];
  let invalidResults = 0;

  for (const candidate of output.results) {
    const result = sanitizeNormalizedMediaTitle(candidate, expectedMediaType);

    if (result) {
      results.push(result);
    } else {
      invalidResults += 1;
    }
  }

  if (output.results.length > 0 && results.length === 0) {
    return {
      ok: false,
      internalMessage: "Every provider result was malformed.",
    };
  }

  const raw: ProviderRawPayload[] = [];
  let invalidRaw = 0;

  for (const candidate of output.raw) {
    const payload = sanitizeRawPayload(candidate);

    if (payload) {
      raw.push(payload);
    } else {
      invalidRaw += 1;
    }
  }

  const warnings: string[] = [];

  if (invalidResults > 0) {
    warnings.push(
      `${invalidResults} provider result(s) were discarded because they were malformed.`,
    );
  }

  if (invalidRaw > 0) {
    warnings.push(
      `${invalidRaw} provider payload(s) were discarded because they were malformed.`,
    );
  }

  return {
    ok: true,
    value: { results, raw, warnings },
  };
}

function sanitizeNormalizedMediaTitle(
  candidate: unknown,
  expectedMediaType: MediaType,
): NormalizedMediaTitle | null {
  if (!isRecord(candidate) || !hasOwn(candidate, "mediaType")) {
    return null;
  }

  const mediaType = candidate.mediaType;

  if (mediaType !== "anime" && mediaType !== "manga") {
    return null;
  }

  if (mediaType !== expectedMediaType) {
    return null;
  }

  const title = readRequiredString(candidate, "title");

  if (title === null) {
    return null;
  }

  const englishTitle = readNullableString(candidate, "englishTitle");
  const romajiTitle = readNullableString(candidate, "romajiTitle");
  const nativeTitle = readNullableString(candidate, "nativeTitle");
  const synopsis = readNullableString(candidate, "synopsis");
  const coverImageUrl = readNullableString(candidate, "coverImageUrl");
  const bannerImageUrl = readNullableString(candidate, "bannerImageUrl");
  const format = readNullableString(candidate, "format");
  const status = readNullableString(candidate, "status");
  const startDate = readNullableString(candidate, "startDate");
  const endDate = readNullableString(candidate, "endDate");
  const season = readNullableString(candidate, "season");

  if (
    englishTitle === INVALID ||
    romajiTitle === INVALID ||
    nativeTitle === INVALID ||
    synopsis === INVALID ||
    coverImageUrl === INVALID ||
    bannerImageUrl === INVALID ||
    format === INVALID ||
    status === INVALID ||
    startDate === INVALID ||
    endDate === INVALID ||
    season === INVALID
  ) {
    return null;
  }

  const episodeCount = readNullableInteger(candidate, "episodeCount", 0);
  const chapterCount = readNullableInteger(candidate, "chapterCount", 0);
  const volumeCount = readNullableInteger(candidate, "volumeCount", 0);
  const year = readNullableInteger(candidate, "year", 0);

  if (
    episodeCount === INVALID ||
    chapterCount === INVALID ||
    volumeCount === INVALID ||
    year === INVALID
  ) {
    return null;
  }

  const genres = readStringArray(candidate, "genres");

  if (genres === INVALID) {
    return null;
  }

  const sources = sanitizeProviderRefs(candidate.sources);

  if (sources === null) {
    return null;
  }

  const externalIds = sanitizeExternalIdMap(candidate.externalIds);

  if (externalIds === null) {
    return null;
  }

  const provenance = sanitizeProvenance(candidate.provenance);

  if (provenance === null) {
    return null;
  }

  if (sources.length === 0 && Object.keys(externalIds).length === 0) {
    return null;
  }

  return {
    mediaType,
    title,
    englishTitle,
    romajiTitle,
    nativeTitle,
    synopsis,
    coverImageUrl,
    bannerImageUrl,
    episodeCount,
    chapterCount,
    volumeCount,
    format,
    status,
    startDate,
    endDate,
    genres,
    season,
    year,
    sources,
    externalIds,
    provenance,
  };
}

function sanitizeProviderRefs(value: unknown): ProviderRef[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const refs: ProviderRef[] = [];

  for (const candidate of value) {
    const ref = sanitizeProviderRef(candidate);

    if (!ref) {
      return null;
    }

    refs.push(ref);
  }

  return refs;
}

function sanitizeProviderRef(candidate: unknown): ProviderRef | null {
  if (!isRecord(candidate)) {
    return null;
  }

  const providerId = readRequiredString(candidate, "providerId");
  const externalId = readRequiredString(candidate, "externalId");
  const providerUrl = readNullableString(candidate, "providerUrl");

  if (
    providerId === null ||
    externalId === null ||
    providerUrl === INVALID
  ) {
    return null;
  }

  return { providerId, externalId, providerUrl };
}

function sanitizeExternalIdMap(
  value: unknown,
): Record<string, string> | null {
  if (!isRecord(value)) {
    return null;
  }

  const externalIds: Record<string, string> = {};

  for (const [providerId, externalId] of Object.entries(value)) {
    if (!providerId.trim()) {
      return null;
    }

    if (typeof externalId !== "string" || !externalId.trim()) {
      return null;
    }

    setOwnProperty(externalIds, providerId, externalId);
  }

  return externalIds;
}

function sanitizeProvenance(value: unknown): ProviderProvenance[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const provenance: ProviderProvenance[] = [];

  for (const candidate of value) {
    if (!isRecord(candidate)) {
      return null;
    }

    const providerId = readRequiredString(candidate, "providerId");
    const externalId = readRequiredString(candidate, "externalId");
    const providerUrl = readNullableString(candidate, "providerUrl");
    const fetchedAt = readRequiredString(candidate, "fetchedAt");

    if (
      providerId === null ||
      externalId === null ||
      fetchedAt === null ||
      providerUrl === INVALID
    ) {
      return null;
    }

    provenance.push({ providerId, externalId, providerUrl, fetchedAt });
  }

  return provenance;
}

function sanitizeRawPayload(candidate: unknown): ProviderRawPayload | null {
  if (!isRecord(candidate)) {
    return null;
  }

  const providerId = readRequiredString(candidate, "providerId");
  const externalId = readRequiredString(candidate, "externalId");
  const providerUrl = readNullableString(candidate, "providerUrl");
  const fetchedAt = readRequiredString(candidate, "fetchedAt");

  if (
    providerId === null ||
    externalId === null ||
    fetchedAt === null ||
    providerUrl === INVALID
  ) {
    return null;
  }

  return {
    providerId,
    externalId,
    providerUrl,
    fetchedAt,
    payload: candidate.payload,
  };
}

function readRequiredString(
  record: Record<string, unknown>,
  key: string,
): string | null {
  if (!hasOwn(record, key)) {
    return null;
  }

  const value = record[key];

  if (typeof value !== "string" || !value.trim()) {
    return null;
  }

  return value;
}

function readNullableString(
  record: Record<string, unknown>,
  key: string,
): string | null | Invalid {
  if (!hasOwn(record, key)) {
    return INVALID;
  }

  const value = record[key];

  if (value === null) {
    return null;
  }

  if (typeof value !== "string") {
    return INVALID;
  }

  return value;
}

function readNullableInteger(
  record: Record<string, unknown>,
  key: string,
  minimum: number,
): number | null | Invalid {
  if (!hasOwn(record, key)) {
    return INVALID;
  }

  const value = record[key];

  if (value === null) {
    return null;
  }

  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < minimum
  ) {
    return INVALID;
  }

  return value;
}

function readStringArray(
  record: Record<string, unknown>,
  key: string,
): string[] | Invalid {
  if (!hasOwn(record, key)) {
    return INVALID;
  }

  const value = record[key];

  if (!Array.isArray(value)) {
    return INVALID;
  }

  const result: string[] = [];

  for (const item of value) {
    if (typeof item !== "string") {
      return INVALID;
    }

    result.push(item);
  }

  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function setOwnProperty(
  target: Record<string, string>,
  key: string,
  value: string,
) {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

function normalizeLimit(limit: number | undefined) {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_SEARCH_LIMIT;
  }

  return Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.trunc(limit)));
}

function normalizeTimeout(timeoutMs: number | undefined) {
  if (timeoutMs === undefined || !Number.isFinite(timeoutMs)) {
    return DEFAULT_PROVIDER_TIMEOUT_MS;
  }

  return Math.max(1, Math.trunc(timeoutMs));
}

/**
 * Provider-neutral catalogue types.
 *
 * These types are deliberately independent of any specific metadata provider.
 * Provider adapters normalize their own payloads into `NormalizedMediaTitle`
 * and keep the original payload in `ProviderRawPayload`, which must never be
 * sent to the browser.
 */

export type MediaType = "anime" | "manga";

/** A stable reference to a title inside one provider's catalogue. */
export type ProviderRef = {
  /** Identifier of the adapter that produced the reference. */
  providerId: string;
  /** The provider's own identifier for the title. */
  externalId: string;
  /** Canonical provider page, when one is available. */
  providerUrl: string | null;
};

/** Records when and where a normalized title's metadata was obtained. */
export type ProviderProvenance = {
  providerId: string;
  externalId: string;
  providerUrl: string | null;
  /** ISO-8601 timestamp for the provider fetch. */
  fetchedAt: string;
};

/**
 * Server-only raw provider payload.
 *
 * This exists so future catalog ingestion can persist the original payload in
 * `media_title_sources.raw_data`. Never serialize it into a browser response.
 */
export type ProviderRawPayload = {
  providerId: string;
  externalId: string;
  providerUrl: string | null;
  /** ISO-8601 timestamp for the provider fetch. */
  fetchedAt: string;
  payload: unknown;
};

/**
 * A title normalized across providers.
 *
 * `sources` should contain at least one reference; the type cannot express that
 * invariant, so adapters and merge helpers are responsible for preserving it.
 */
export type NormalizedMediaTitle = {
  mediaType: MediaType;

  title: string;
  englishTitle: string | null;
  romajiTitle: string | null;
  nativeTitle: string | null;
  synopsis: string | null;

  coverImageUrl: string | null;
  bannerImageUrl: string | null;

  episodeCount: number | null;
  chapterCount: number | null;
  volumeCount: number | null;

  format: string | null;
  status: string | null;
  startDate: string | null;
  endDate: string | null;
  genres: string[];
  season: string | null;
  year: number | null;

  /** Every provider reference known for this title. */
  sources: ProviderRef[];
  /** Convenience map of provider ID to external ID. */
  externalIds: Record<string, string>;
  /** Fetch provenance for every contributing provider reference. */
  provenance: ProviderProvenance[];
};

/**
 * A provider-neutral search result.
 *
 * Search results intentionally use the same shape as title details so a result
 * can be selected and merged without a second provider-specific type.
 */
export type MediaSearchResult = NormalizedMediaTitle;

export type ProviderErrorCode =
  | "timeout"
  | "aborted"
  | "network"
  | "invalid_request"
  | "unauthorized"
  | "rate_limited"
  | "not_found"
  | "invalid_response"
  | "unavailable"
  | "unknown";

export type ProviderErrorInfo = {
  providerId: string;
  code: ProviderErrorCode;
  message: string;
  /** Present when the provider reports how long the caller should wait. */
  retryAfterSeconds: number | null;
};

export type ProviderSkipReason =
  | "empty_query"
  | "unsupported_media_type";

export type ProviderStatus =
  | {
      providerId: string;
      status: "success";
      resultCount: number;
      durationMs: number;
      /** Safe, client-facing notes about discarded provider data. */
      warnings?: string[];
    }
  | {
      providerId: string;
      status: "error";
      error: ProviderErrorInfo;
      durationMs: number;
    }
  | {
      providerId: string;
      status: "skipped";
      reason: ProviderSkipReason;
      durationMs: number;
    };

export type MediaSearchOutcome = "success" | "partial" | "failure";

/** Client-safe search response. */
export type MediaSearchResponse = {
  outcome: MediaSearchOutcome;
  /** Merged, provider-neutral results safe to send to the browser. */
  results: MediaSearchResult[];
  statuses: ProviderStatus[];
  /**
   * Type-level guard: client-safe responses never carry raw provider data.
   * Server-side orchestration uses `MediaSearchServerResponse` instead.
   */
  rawProviderData?: never;
};

/**
 * Server-only diagnostic detail.
 *
 * This may contain upstream error text and must never be included in a
 * client-safe response.
 */
export type MediaProviderDiagnostic = {
  providerId: string;
  code: ProviderErrorCode;
  message: string;
  retryAfterSeconds: number | null;
};

/**
 * Server-side search result.
 *
 * This intentionally does not extend `MediaSearchResponse`: the required
 * `rawProviderData` field makes it structurally incompatible with the
 * client-safe type. Use `toClientMediaSearchResponse` before returning a
 * response to the browser.
 */
export type MediaSearchServerResponse = {
  outcome: MediaSearchOutcome;
  results: MediaSearchResult[];
  statuses: ProviderStatus[];
  rawProviderData: ProviderRawPayload[];
  /** Server-only diagnostics; stripped from client-safe responses. */
  internalDiagnostics: MediaProviderDiagnostic[];
};

/**
 * Input contract for future manual catalogue creation.
 *
 * Manual titles will still receive a provider reference (`manual`) when they
 * are persisted, so the rest of the catalogue can treat them like any other
 * source.
 */
export type ManualMediaInput = {
  mediaType: MediaType;
  title: string;
  englishTitle?: string | null;
  romajiTitle?: string | null;
  nativeTitle?: string | null;
  synopsis?: string | null;
  coverImageUrl?: string | null;
  bannerImageUrl?: string | null;
  episodeCount?: number | null;
  chapterCount?: number | null;
  volumeCount?: number | null;
  format?: string | null;
  status?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  genres?: string[];
  season?: string | null;
  year?: number | null;
};

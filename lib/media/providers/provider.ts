import "server-only";

import type {
  MediaSearchResult,
  MediaType,
  NormalizedMediaTitle,
  ProviderErrorCode,
  ProviderRawPayload,
} from "../types";

export type ProviderCapabilities = {
  anime: boolean;
  manga: boolean;
  /** Whether `getDetails` is implemented for the supported media types. */
  details: boolean;
};

export type ProviderSearchInput = {
  query: string;
  mediaType: MediaType;
  limit: number;
  /** Aborted by the orchestrator on timeout or caller cancellation. */
  signal: AbortSignal;
};

export type ProviderDetailsInput = {
  mediaType: MediaType;
  externalId: string;
  signal: AbortSignal;
};

export type ProviderSearchOutput = {
  /** Client-safe normalized results. */
  results: MediaSearchResult[];
  /** Server-only payloads for future provenance storage. */
  raw: ProviderRawPayload[];
};

/**
 * Common contract for every catalogue provider adapter.
 *
 * Implementations own all provider-specific request and response handling.
 * The orchestrator only depends on this interface.
 */
export interface MediaProvider {
  /** Stable identifier used in provider references and diagnostics. */
  readonly id: string;
  /** Human-readable provider name for diagnostics. */
  readonly label: string;
  readonly capabilities: ProviderCapabilities;

  search(input: ProviderSearchInput): Promise<ProviderSearchOutput>;

  getDetails(
    input: ProviderDetailsInput,
  ): Promise<NormalizedMediaTitle | null>;
}

/**
 * Error an adapter can throw to report a normalized provider failure.
 *
 * Adapters should use this for HTTP/API failures so the orchestrator can expose
 * a meaningful error code instead of a generic failure.
 */
export class MediaProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly retryAfterSeconds: number | null;

  constructor(
    code: ProviderErrorCode,
    message: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "MediaProviderError";
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

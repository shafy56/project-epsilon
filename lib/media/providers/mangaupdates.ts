import "server-only";

import {
  getMangaUpdatesSeriesById,
  searchMangaUpdatesSeries,
  type MangaUpdatesSeriesRecord,
} from "../../mangaupdates/client";
import type {
  NormalizedMediaTitle,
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

/** Stable provider id; seeded in `media_providers` only by a later migration. */
export const MANGAUPDATES_PROVIDER_ID = "mangaupdates";

const MANGAUPDATES_PROVIDER_LABEL = "MangaUpdates";

const MANGAUPDATES_CAPABILITIES: ProviderCapabilities = {
  anime: false,
  manga: true,
  details: true,
};

/**
 * MangaUpdates adapter for the provider-independent media foundation.
 *
 * Normalizes validated, bounded client records into `NormalizedMediaTitle`.
 * Raw curated records stay in the server-only `raw` array; normalized
 * results never carry upstream payloads, authors, categories, or status
 * prose beyond the conservative `status` mapping documented below.
 */
export const mangaupdatesMediaProvider: MediaProvider = {
  id: MANGAUPDATES_PROVIDER_ID,
  label: MANGAUPDATES_PROVIDER_LABEL,
  capabilities: MANGAUPDATES_CAPABILITIES,
  search: searchMangaUpdates,
  getDetails: getMangaUpdatesDetails,
};

async function searchMangaUpdates(
  input: ProviderSearchInput,
): Promise<ProviderSearchOutput> {
  if (input.mediaType !== "manga") {
    return { results: [], raw: [] };
  }

  const records = await searchMangaUpdatesSeries(input.query, {
    signal: input.signal,
    limit: input.limit,
  });
  const fetchedAt = new Date().toISOString();
  const results: NormalizedMediaTitle[] = [];
  const raw: ProviderRawPayload[] = [];

  for (const record of records) {
    const normalized = normalizeMangaUpdatesRecord(record, fetchedAt);
    if (!normalized) {
      continue;
    }
    results.push(normalized);
    raw.push(createRawPayload(record, normalized, fetchedAt));
  }

  if (records.length > 0 && results.length === 0) {
    throw new MediaProviderError(
      "invalid_response",
      "MangaUpdates returned no usable manga entries.",
    );
  }

  return { results, raw };
}

/**
 * Details for one MangaUpdates series: the normalized title plus the
 * validated, curated client record it was derived from. Server-side only —
 * the curated record carries authors, raw status text, and other ancillary
 * metadata that future ingestion may persist, and must never be serialized
 * to a client. Uses the client's cached/coalesced details call, so pairing
 * this with `getDetails` for the same id costs one upstream request.
 *
 * Returns `null` for unsupported series types; throws `MediaProviderError`
 * for invalid ids and unusable responses, and propagates caller
 * cancellation unchanged, exactly like `getDetails`.
 */
export async function getMangaUpdatesDetailsRecord(
  input: ProviderDetailsInput,
): Promise<{
  normalized: NormalizedMediaTitle;
  record: MangaUpdatesSeriesRecord;
} | null> {
  if (input.mediaType !== "manga") {
    return null;
  }

  const externalId = parsePositiveSafeInteger(input.externalId);
  if (externalId === null) {
    throw new MediaProviderError(
      "invalid_request",
      "The supplied MangaUpdates series id is invalid.",
    );
  }

  const record = await getMangaUpdatesSeriesById(externalId, {
    signal: input.signal,
  });
  if (record === null) {
    // Unsupported series type (never coerced into manga).
    return null;
  }

  const normalized = normalizeMangaUpdatesRecord(
    record,
    new Date().toISOString(),
  );
  if (!normalized) {
    throw new MediaProviderError(
      "invalid_response",
      "MangaUpdates returned an unusable manga entry.",
    );
  }
  return { normalized, record };
}

/**
 * Stored `provider_id` for a validated MangaUpdates record, namespaced by
 * the provider's own series type (e.g. `manga:51239621230`). Derived only
 * from the validated record — never from arbitrary caller-supplied strings.
 * The native numeric id remains available on the record itself
 * (`record.seriesId`) and in normalized `externalIds`.
 */
export function getMangaUpdatesStoredProviderId(
  record: MangaUpdatesSeriesRecord,
): string {
  return `${record.type.toLowerCase()}:${record.seriesId}`;
}

async function getMangaUpdatesDetails(
  input: ProviderDetailsInput,
): Promise<NormalizedMediaTitle | null> {
  const details = await getMangaUpdatesDetailsRecord(input);
  return details?.normalized ?? null;
}

function normalizeMangaUpdatesRecord(
  record: MangaUpdatesSeriesRecord,
  fetchedAt: string,
): NormalizedMediaTitle | null {
  const title = record.title.trim();
  if (title.length === 0) {
    return null;
  }

  // Conservative: only an explicit provider `completed: true` maps to a
  // normalized status. `completed: false` is not assumed to mean "Ongoing";
  // the raw status text remains available only in server-side curated
  // records (`statusRaw`), never in client-visible normalized results.
  // Search records carry no completed/status fields, so search status is
  // always null.
  const status = record.completed === true ? "Completed" : null;

  return {
    mediaType: "manga",
    title,
    englishTitle: null,
    // Consistent with the Jikan adapter convention: the provider's primary
    // title doubles as the romaji/default title. English/native titles are
    // never guessed from `associated[]`.
    romajiTitle: title,
    nativeTitle: null,
    synopsis: record.description,
    coverImageUrl: record.imageOriginalUrl ?? record.imageThumbUrl,
    bannerImageUrl: null,
    episodeCount: null,
    chapterCount: record.latestChapter,
    volumeCount: null,
    format: record.type,
    status,
    startDate: null,
    endDate: null,
    genres: [...record.genres],
    season: null,
    year: record.year,
    sources: [
      {
        providerId: MANGAUPDATES_PROVIDER_ID,
        externalId: record.seriesId,
        providerUrl: record.url,
      },
    ],
    externalIds: {
      [MANGAUPDATES_PROVIDER_ID]: record.seriesId,
    },
    provenance: [
      {
        providerId: MANGAUPDATES_PROVIDER_ID,
        externalId: record.seriesId,
        providerUrl: record.url,
        fetchedAt,
      },
    ],
  };
}

function createRawPayload(
  record: MangaUpdatesSeriesRecord,
  normalized: NormalizedMediaTitle,
  fetchedAt: string,
): ProviderRawPayload {
  const source = normalized.sources[0];
  return {
    providerId: MANGAUPDATES_PROVIDER_ID,
    externalId: source.externalId,
    providerUrl: source.providerUrl,
    fetchedAt,
    // Server-only curated record (validated and bounded by the client);
    // never the full upstream response.
    payload: record,
  };
}

function parsePositiveSafeInteger(value: string): string | null {
  const trimmed = value.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return null;
  }
  return Number.isSafeInteger(Number(trimmed)) ? trimmed : null;
}

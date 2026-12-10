/**
 * Client-safe manga search result projected by `/api/manga/search`.
 *
 * Contains only the fields the manga search UI needs. Raw provider payloads,
 * authors/publishers/categories, internal provenance, and provider error
 * details are intentionally absent.
 */
export type MangaSearchResult = {
  /** MangaUpdates series id, kept as an opaque string. */
  externalId: string;
  title: string;
  synopsis: string | null;
  coverImageUrl: string | null;
  year: number | null;
  format: string | null;
  chapterCount: number | null;
  genres: string[];
  /** Attribution: the provider these fields came from. */
  providerId: string;
  providerName: string;
  providerUrl: string | null;
};

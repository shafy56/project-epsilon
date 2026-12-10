import type {
  MediaType,
  NormalizedMediaTitle,
  ProviderProvenance,
  ProviderRef,
} from "./types";

const TITLE_SEPARATOR = /[^\p{L}\p{N}]+/gu;

/**
 * Normalize a title for duplicate detection only. Never use this value for
 * display.
 */
export function normalizeMediaTitle(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(TITLE_SEPARATOR, " ")
    .trim();
}

/**
 * Group results that represent the same title.
 *
 * Exact provider references are matched first (the strongest signal). Remaining
 * groups are matched by normalized title, media type, year and format, but only
 * when their provider namespaces do not conflict. A conflicting provider ID
 * means the entries cannot be the same work and keeps them separate.
 */
export function groupDuplicateMedia(
  results: readonly NormalizedMediaTitle[],
): NormalizedMediaTitle[][] {
  const count = results.length;

  if (count === 0) {
    return [];
  }

  const parent = Array.from({ length: count }, (_, index) => index);

  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) {
      root = parent[root];
    }

    let cursor = index;
    while (parent[cursor] !== cursor) {
      const next = parent[cursor];
      parent[cursor] = root;
      cursor = next;
    }

    return root;
  };

  const union = (left: number, right: number) => {
    const leftRoot = find(left);
    const rightRoot = find(right);

    if (leftRoot !== rightRoot) {
      parent[rightRoot] = leftRoot;
    }
  };

  const ownerByRef = new Map<string, number>();

  results.forEach((result, index) => {
    for (const ref of getProviderRefs(result)) {
      const refKey = getProviderRefKey(
        result.mediaType,
        ref.providerId,
        ref.externalId,
      );

      if (!refKey) {
        continue;
      }

      const owner = ownerByRef.get(refKey);

      if (owner === undefined) {
        ownerByRef.set(refKey, index);
      } else {
        union(owner, index);
      }
    }
  });

  const exactGroups = new Map<number, number[]>();

  for (let index = 0; index < count; index += 1) {
    const root = find(index);
    const group = exactGroups.get(root);

    if (group) {
      group.push(index);
    } else {
      exactGroups.set(root, [index]);
    }
  }

  const providersByGroup = new Map<number, Map<string, Set<string>>>();

  for (const indexes of exactGroups.values()) {
    const representative = indexes[0];
    const providers = new Map<string, Set<string>>();

    for (const index of indexes) {
      for (const ref of getProviderRefs(results[index])) {
        addProviderId(providers, ref.providerId, ref.externalId);
      }
    }

    providersByGroup.set(representative, providers);
  }

  const groupsBySecondaryKey = new Map<string, number[]>();

  for (const indexes of exactGroups.values()) {
    const representative = indexes[0];
    const key = getSecondaryKeyForGroup(results, indexes);

    if (!key) {
      continue;
    }

    const matching = groupsBySecondaryKey.get(key);

    if (matching) {
      matching.push(representative);
    } else {
      groupsBySecondaryKey.set(key, [representative]);
    }
  }

  for (const representatives of groupsBySecondaryKey.values()) {
    if (representatives.length < 2) {
      continue;
    }

    // Cluster only groups whose provider IDs do not contradict each other.
    const clusters: number[][] = [];

    for (const representative of representatives) {
      const cluster = clusters.find((members) =>
        members.every(
          (member) =>
            !providersConflict(
              providersByGroup.get(member),
              providersByGroup.get(representative),
            ),
        ),
      );

      if (cluster) {
        cluster.push(representative);
      } else {
        clusters.push([representative]);
      }
    }

    for (const cluster of clusters) {
      const [first, ...rest] = cluster;

      for (const member of rest) {
        union(first, member);
      }
    }
  }

  const mergedGroups = new Map<number, NormalizedMediaTitle[]>();

  for (let index = 0; index < count; index += 1) {
    const root = find(index);
    const group = mergedGroups.get(root);

    if (group) {
      group.push(results[index]);
    } else {
      mergedGroups.set(root, [results[index]]);
    }
  }

  return [...mergedGroups.values()];
}

/**
 * Merge duplicate results into one title per work while preserving every
 * provider reference and provenance record.
 */
export function mergeMediaResults(
  results: readonly NormalizedMediaTitle[],
): NormalizedMediaTitle[] {
  return groupDuplicateMedia(results).map((group) => mergeGroup(group));
}

function getProviderRefs(result: NormalizedMediaTitle): ProviderRef[] {
  const refs = new Map<string, ProviderRef>();

  for (const source of result.sources) {
    const key = getProviderRefKey(
      result.mediaType,
      source.providerId,
      source.externalId,
    );

    if (key) {
      refs.set(key, source);
    }
  }

  for (const [providerId, externalId] of Object.entries(result.externalIds)) {
    const key = getProviderRefKey(result.mediaType, providerId, externalId);

    if (key && !refs.has(key)) {
      refs.set(key, { providerId, externalId, providerUrl: null });
    }
  }

  return [...refs.values()];
}

function getProviderRefKey(
  mediaType: MediaType,
  providerId: string,
  externalId: string,
): string | null {
  if (!providerId.trim() || !externalId.trim()) {
    return null;
  }

  return `${mediaType}:${providerId}:${externalId}`;
}

function addProviderId(
  providers: Map<string, Set<string>>,
  providerId: string,
  externalId: string,
) {
  if (!providerId.trim() || !externalId.trim()) {
    return;
  }

  const ids = providers.get(providerId);

  if (ids) {
    ids.add(externalId);
  } else {
    providers.set(providerId, new Set([externalId]));
  }
}

function providersConflict(
  left: Map<string, Set<string>> | undefined,
  right: Map<string, Set<string>> | undefined,
) {
  if (!left || !right) {
    return false;
  }

  for (const [providerId, leftIds] of left) {
    const rightIds = right.get(providerId);

    if (!rightIds) {
      continue;
    }

    if (leftIds.size !== rightIds.size) {
      return true;
    }

    for (const externalId of leftIds) {
      if (!rightIds.has(externalId)) {
        return true;
      }
    }
  }

  return false;
}

function getSecondaryKeyForGroup(
  results: readonly NormalizedMediaTitle[],
  indexes: readonly number[],
): string | null {
  if (indexes.length === 0) {
    return null;
  }

  // Prefer the most complete member, then fall back to other members for
  // individual fields. A missing year or format on the first record must not
  // stop the group from participating in secondary matching.
  const members = indexes.map((index) => results[index]);
  const preferred = pickMostComplete(members);
  const ordered = [
    preferred,
    ...members.filter((entry) => entry !== preferred),
  ];

  const title = firstUsableTitle(ordered);
  const year = firstUsableYear(ordered);
  const format = firstUsableFormat(ordered);

  // Year and format are required deliberately: without them, title-only
  // matching is too ambiguous to merge automatically.
  if (!title || year === null || !format) {
    return null;
  }

  return `${preferred.mediaType}|${year}|${format}|${title}`;
}

function firstUsableTitle(
  entries: readonly NormalizedMediaTitle[],
): string | null {
  for (const entry of entries) {
    const title = normalizeMediaTitle(entry.title);

    if (title) {
      return title;
    }
  }

  return null;
}

function firstUsableYear(
  entries: readonly NormalizedMediaTitle[],
): number | null {
  for (const entry of entries) {
    if (
      entry.year !== null &&
      entry.year !== undefined &&
      Number.isFinite(entry.year)
    ) {
      return entry.year;
    }
  }

  return null;
}

function firstUsableFormat(
  entries: readonly NormalizedMediaTitle[],
): string | null {
  for (const entry of entries) {
    const format = entry.format?.trim().toLowerCase();

    if (format) {
      return format;
    }
  }

  return null;
}

type TextField =
  | "title"
  | "englishTitle"
  | "romajiTitle"
  | "nativeTitle"
  | "coverImageUrl"
  | "bannerImageUrl"
  | "format"
  | "status"
  | "startDate"
  | "endDate"
  | "season";

type NumberField =
  | "episodeCount"
  | "chapterCount"
  | "volumeCount"
  | "year";

function mergeGroup(
  entries: readonly NormalizedMediaTitle[],
): NormalizedMediaTitle {
  const base = pickMostComplete(entries);
  const ordered = [base, ...entries.filter((entry) => entry !== base)];
  const sources = mergeProviderRefs(ordered);

  const merged: NormalizedMediaTitle = {
    mediaType: base.mediaType,
    title: chooseText(ordered, "title") ?? base.title,
    englishTitle: chooseText(ordered, "englishTitle"),
    romajiTitle: chooseText(ordered, "romajiTitle"),
    nativeTitle: chooseText(ordered, "nativeTitle"),
    synopsis: chooseLongestText(ordered, "synopsis"),
    coverImageUrl: chooseText(ordered, "coverImageUrl"),
    bannerImageUrl: chooseText(ordered, "bannerImageUrl"),
    episodeCount: chooseNumber(ordered, "episodeCount"),
    chapterCount: chooseNumber(ordered, "chapterCount"),
    volumeCount: chooseNumber(ordered, "volumeCount"),
    format: chooseText(ordered, "format"),
    status: chooseText(ordered, "status"),
    startDate: chooseText(ordered, "startDate"),
    endDate: chooseText(ordered, "endDate"),
    genres: mergeGenres(ordered),
    season: chooseText(ordered, "season"),
    year: chooseNumber(ordered, "year"),
    sources,
    externalIds: externalIdsFromRefs(sources),
    provenance: mergeProvenance(ordered),
  };

  return merged;
}

type Completeness = {
  /** Number of populated metadata fields. */
  fields: number;
  /** Number of provider references, used as a tie-breaker. */
  refs: number;
  /** Number of provenance records, used as a tie-breaker. */
  provenance: number;
};

function pickMostComplete(
  entries: readonly NormalizedMediaTitle[],
): NormalizedMediaTitle {
  let best = entries[0];
  let bestScore = completenessScore(best);

  for (const entry of entries.slice(1)) {
    const score = completenessScore(entry);

    // Stable input order wins exact ties, so merging stays deterministic.
    if (isMoreComplete(score, bestScore)) {
      best = entry;
      bestScore = score;
    }
  }

  return best;
}

function completenessScore(entry: NormalizedMediaTitle): Completeness {
  const values: Array<unknown> = [
    entry.title,
    entry.englishTitle,
    entry.romajiTitle,
    entry.nativeTitle,
    entry.synopsis,
    entry.coverImageUrl,
    entry.bannerImageUrl,
    entry.episodeCount,
    entry.chapterCount,
    entry.volumeCount,
    entry.format,
    entry.status,
    entry.startDate,
    entry.endDate,
    entry.season,
    entry.year,
  ];

  let fields = 0;

  for (const value of values) {
    if (value !== null && value !== undefined && value !== "") {
      fields += 1;
    }
  }

  if (entry.genres.length > 0) {
    fields += 1;
  }

  return {
    fields,
    refs: entry.sources.length,
    provenance: entry.provenance.length,
  };
}

function isMoreComplete(candidate: Completeness, current: Completeness) {
  if (candidate.fields !== current.fields) {
    return candidate.fields > current.fields;
  }

  if (candidate.refs !== current.refs) {
    return candidate.refs > current.refs;
  }

  return candidate.provenance > current.provenance;
}

function chooseText(
  entries: readonly NormalizedMediaTitle[],
  field: TextField,
): string | null {
  for (const entry of entries) {
    const value = entry[field]?.trim();

    if (value) {
      return value;
    }
  }

  return null;
}

function chooseLongestText(
  entries: readonly NormalizedMediaTitle[],
  field: "synopsis",
): string | null {
  let best: string | null = null;

  for (const entry of entries) {
    const value = entry[field]?.trim();

    if (value && (best === null || value.length > best.length)) {
      best = value;
    }
  }

  return best;
}

function chooseNumber(
  entries: readonly NormalizedMediaTitle[],
  field: NumberField,
): number | null {
  // Prefer the value reported by the most records. Ties fall back to the first
  // occurrence in the deterministic merged order, so one outlier cannot
  // silently override a consensus.
  const counts = new Map<number, number>();
  let firstValue: number | null = null;

  for (const entry of entries) {
    const value = entry[field];

    if (
      value === null ||
      value === undefined ||
      !Number.isFinite(value)
    ) {
      continue;
    }

    if (firstValue === null) {
      firstValue = value;
    }

    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  if (firstValue === null) {
    return null;
  }

  let best = firstValue;
  let bestCount = counts.get(firstValue) ?? 0;

  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }

  return best;
}

function mergeGenres(entries: readonly NormalizedMediaTitle[]): string[] {
  const seen = new Set<string>();
  const genres: string[] = [];

  for (const entry of entries) {
    for (const genre of entry.genres) {
      const value = genre.trim();

      if (!value) {
        continue;
      }

      const key = value.toLowerCase();

      if (!seen.has(key)) {
        seen.add(key);
        genres.push(value);
      }
    }
  }

  return genres;
}

function mergeProviderRefs(
  entries: readonly NormalizedMediaTitle[],
): ProviderRef[] {
  const refs = new Map<string, ProviderRef>();

  for (const entry of entries) {
    for (const source of entry.sources) {
      const key = getProviderRefKey(
        entry.mediaType,
        source.providerId,
        source.externalId,
      );

      if (!key) {
        continue;
      }

      const existing = refs.get(key);

      if (!existing) {
        refs.set(key, { ...source });
      } else if (!existing.providerUrl && source.providerUrl) {
        refs.set(key, { ...existing, providerUrl: source.providerUrl });
      }
    }
  }

  // Preserve references that only exist in `externalIds` so `sources` and
  // `externalIds` describe the same set of provider references.
  for (const entry of entries) {
    for (const [providerId, externalId] of Object.entries(entry.externalIds)) {
      const key = getProviderRefKey(entry.mediaType, providerId, externalId);

      if (key && !refs.has(key)) {
        refs.set(key, { providerId, externalId, providerUrl: null });
      }
    }
  }

  return [...refs.values()];
}

function externalIdsFromRefs(
  refs: readonly ProviderRef[],
): Record<string, string> {
  const externalIds: Record<string, string> = {};

  for (const ref of refs) {
    if (!Object.prototype.hasOwnProperty.call(externalIds, ref.providerId)) {
      setOwnProperty(externalIds, ref.providerId, ref.externalId);
    }
  }

  return externalIds;
}

function setOwnProperty(
  target: Record<string, string>,
  key: string,
  value: string,
) {
  // defineProperty keeps `__proto__` and other prototype-like provider IDs as
  // ordinary own properties instead of mutating the object prototype.
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

function mergeProvenance(
  entries: readonly NormalizedMediaTitle[],
): ProviderProvenance[] {
  const byRef = new Map<string, ProviderProvenance>();

  for (const entry of entries) {
    for (const item of entry.provenance) {
      const key = getProviderRefKey(
        entry.mediaType,
        item.providerId,
        item.externalId,
      );

      if (!key) {
        continue;
      }

      const existing = byRef.get(key);

      if (!existing) {
        byRef.set(key, { ...item });
      } else if (!existing.providerUrl && item.providerUrl) {
        byRef.set(key, { ...existing, providerUrl: item.providerUrl });
      }
    }
  }

  const provenance = [...byRef.values()];

  return provenance;
}

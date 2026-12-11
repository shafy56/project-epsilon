import { createClient } from "./supabase/server";

export type MangaMediaTitle = {
  title: string;
  title_native: string | null;
  cover_image_url: string | null;
  total_chapters: number | null;
};

export type MangaLibraryRecord = {
  id: string;
  title_id: string;
  status: string;
  chapters_read: number;
  rating: number | null;
  updated_at: string;
  media_titles: MangaMediaTitle | MangaMediaTitle[] | null;
};

export type MangaEntry = {
  id: string;
  titleId: string;
  title: string;
  coverImageUrl?: string;
  status: string;
  chaptersRead: number;
  totalChapters: number | null;
  rating: number | null;
  updatedAt: string;
  color: string;
  symbol: string;
};

export type MangaPoster = MangaEntry & {
  progress: number | null;
  chapter: string;
};

export type MangaDataState = {
  records: MangaLibraryRecord[];
  authenticated: boolean;
  errorMessage: string | null;
};

export type MangaLibraryFetchResult = {
  records: MangaLibraryRecord[];
  errorMessage: string | null;
};

export const posterColors = [
  "from-[#261650] via-[#542d86] to-[#0f172f]",
  "from-[#164d5b] via-[#217b82] to-[#10283c]",
  "from-[#5b1d40] via-[#9b3c60] to-[#24152e]",
  "from-[#594118] via-[#ac7a2e] to-[#2c1e25]",
];

export const posterSymbols = ["ε", "旅", "影", "星"];

const MANGA_LIBRARY_LOAD_ERROR =
  "We could not load your manga library. Please try again.";

export async function fetchMangaLibrary(
  userId: string,
): Promise<MangaLibraryFetchResult> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("manga_library")
      .select(
        "id, title_id, status, chapters_read, rating, updated_at, media_titles ( title, title_native, cover_image_url, total_chapters )",
      )
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });

    if (error) {
      return {
        records: [],
        errorMessage: MANGA_LIBRARY_LOAD_ERROR,
      };
    }

    return {
      records: (data ?? []) as unknown as MangaLibraryRecord[],
      errorMessage: null,
    };
  } catch {
    return {
      records: [],
      errorMessage: MANGA_LIBRARY_LOAD_ERROR,
    };
  }
}

export async function fetchAnimeLibraryCount(
  userId: string,
): Promise<number | undefined> {
  try {
    const supabase = await createClient();

    const { count, error } = await supabase
      .from("anime_library")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);

    if (error) {
      return undefined;
    }

    return count ?? undefined;
  } catch {
    return undefined;
  }
}

function getMangaMediaTitle(
  mediaTitle: MangaMediaTitle | MangaMediaTitle[] | null,
): MangaMediaTitle | null {
  return Array.isArray(mediaTitle) ? mediaTitle[0] ?? null : mediaTitle;
}

export function toMangaEntries(
  records: MangaLibraryRecord[],
): MangaEntry[] {
  return records.flatMap((record, index) => {
    const mediaTitle = getMangaMediaTitle(record.media_titles);

    if (!mediaTitle) {
      return [];
    }

    return [
      {
        id: record.id,
        titleId: record.title_id,
        title: mediaTitle.title,
        coverImageUrl: mediaTitle.cover_image_url ?? undefined,
        status: record.status,
        chaptersRead: record.chapters_read,
        totalChapters: mediaTitle.total_chapters,
        rating: record.rating,
        updatedAt: record.updated_at,
        color: posterColors[index % posterColors.length],
        symbol: posterSymbols[index % posterSymbols.length],
      },
    ];
  });
}

export function toMangaPoster(entry: MangaEntry): MangaPoster {
  const hasKnownTotal =
    entry.totalChapters !== null && entry.totalChapters > 0;
  const progress = hasKnownTotal
    ? Math.min(
        100,
        Math.round((entry.chaptersRead / entry.totalChapters!) * 100),
      )
    : null;

  return {
    ...entry,
    progress,
    chapter: hasKnownTotal
      ? `${entry.chaptersRead} / ${entry.totalChapters} ch`
      : `${entry.chaptersRead} ch`,
  };
}

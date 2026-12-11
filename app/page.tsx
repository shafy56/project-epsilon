import type { LucideIcon } from "lucide-react";
import { connection } from "next/server";
import {
  BookOpen,
  CirclePlay,
  Library,
  Menu,
  MoreHorizontal,
  Settings,
  Sparkles,
  Tv,
} from "lucide-react";
import { CoverImage } from "./components/cover-image";
import { AnimeSearch } from "./components/anime-search";
import { MangaSearch } from "./components/manga-search";
import { LogoutButton } from "./components/logout-button";
import { Logo } from "./components/logo";
import { SectionHeading } from "./components/section-heading";
import { StatCard, type StatCardColor } from "./components/stat-card";
import { MediaCard } from "./components/media-card";
import { LibraryState } from "./components/library-state";
import { DesktopNav, MobileNav, TabletNav } from "./components/navigation";
import { createClient } from "../lib/supabase/server";

type MediaTitle = {
  title: string;
  title_native: string | null;
  cover_image_url: string | null;
  total_episodes: number | null;
};

type AnimeLibraryRecord = {
  id: string;
  title_id: string;
  status: string;
  episodes_watched: number;
  rating: number | null;
  updated_at: string;
  media_titles: MediaTitle | MediaTitle[] | null;
};

type AnimeEntry = {
  id: string;
  title: string;
  coverImageUrl?: string;
  status: string;
  episodesWatched: number;
  totalEpisodes: number | null;
  rating: number | null;
  updatedAt: string;
  color: string;
  symbol: string;
};

type Poster = AnimeEntry & {
  progress: number | null;
  episode: string;
};

type MangaMediaTitle = {
  title: string;
  title_native: string | null;
  cover_image_url: string | null;
  total_chapters: number | null;
};

type MangaLibraryRecord = {
  id: string;
  title_id: string;
  status: string;
  chapters_read: number;
  rating: number | null;
  updated_at: string;
  media_titles: MangaMediaTitle | MangaMediaTitle[] | null;
};

type MangaEntry = {
  id: string;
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

type MangaPoster = MangaEntry & {
  progress: number | null;
  chapter: string;
};

const posterColors = [
  "from-[#261650] via-[#542d86] to-[#0f172f]",
  "from-[#164d5b] via-[#217b82] to-[#10283c]",
  "from-[#5b1d40] via-[#9b3c60] to-[#24152e]",
  "from-[#594118] via-[#ac7a2e] to-[#2c1e25]",
];

const posterSymbols = ["ε", "旅", "影", "星"];

type DataState = {
  records: AnimeLibraryRecord[];
  authenticated: boolean;
  errorMessage: string | null;
  userInitials: string;
  userId: string | null;
};

type MangaDataState = {
  records: MangaLibraryRecord[];
  authenticated: boolean;
  errorMessage: string | null;
};

function getUserInitials(
  user: {
    email?: string | null;
    user_metadata?: Record<string, unknown>;
  } | null,
): string {
  const metadataName =
    typeof user?.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : typeof user?.user_metadata?.name === "string"
        ? user.user_metadata.name
        : null;

  const source = metadataName ?? user?.email?.split("@")[0] ?? "";
  const words = source
    .split(/[^a-zA-Z]+/)
    .map((word) => word.trim())
    .filter(Boolean);

  if (words.length === 0) {
    return "ε";
  }
  return words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}

async function loadAnimeLibrary(): Promise<DataState> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError) {
      return {
        records: [],
        authenticated: false,
        errorMessage: "We could not verify your session. Please sign in again.",
        userInitials: "",
        userId: null,
      };
    }

    if (!user) {
      return {
        records: [],
        authenticated: false,
        errorMessage: null,
        userInitials: "",
        userId: null,
      };
    }

    const { data, error } = await supabase
      .from("anime_library")
      .select(
        "id, title_id, status, episodes_watched, rating, updated_at, media_titles ( title, title_native, cover_image_url, total_episodes )",
      )
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false });

    if (error) {
      return {
        records: [],
        authenticated: true,
        errorMessage: "We could not load your anime library. Please try again.",
        userInitials: getUserInitials(user),
        userId: user.id,
      };
    }

    return {
      records: (data ?? []) as unknown as AnimeLibraryRecord[],
      authenticated: true,
      errorMessage: null,
      userInitials: getUserInitials(user),
      userId: user.id,
    };
  } catch {
    return {
      records: [],
      authenticated: false,
      errorMessage: "We could not load your anime library. Please try again.",
      userInitials: "",
      userId: null,
    };
  }
}

async function loadMangaLibrary(userId: string | null): Promise<MangaDataState> {
  if (!userId) {
    return {
      records: [],
      authenticated: false,
      errorMessage: null,
    };
  }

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
        authenticated: true,
        errorMessage: "We could not load your manga library. Please try again.",
      };
    }

    return {
      records: (data ?? []) as unknown as MangaLibraryRecord[],
      authenticated: true,
      errorMessage: null,
    };
  } catch {
    return {
      records: [],
      authenticated: true,
      errorMessage: "We could not load your manga library. Please try again.",
    };
  }
}

function getMediaTitle(
  mediaTitle: MediaTitle | MediaTitle[] | null,
): MediaTitle | null {
  return Array.isArray(mediaTitle) ? mediaTitle[0] ?? null : mediaTitle;
}

function toAnimeEntries(records: AnimeLibraryRecord[]): AnimeEntry[] {
  return records.flatMap((record, index) => {
    const mediaTitle = getMediaTitle(record.media_titles);

    if (!mediaTitle) {
      return [];
    }

    return [
      {
        id: record.id,
        title: mediaTitle.title,
        coverImageUrl: mediaTitle.cover_image_url ?? undefined,
        status: record.status,
        episodesWatched: record.episodes_watched,
        totalEpisodes: mediaTitle.total_episodes,
        rating: record.rating,
        updatedAt: record.updated_at,
        color: posterColors[index % posterColors.length],
        symbol: posterSymbols[index % posterSymbols.length],
      },
    ];
  });
}

function toPoster(entry: AnimeEntry): Poster {
  const progress =
    entry.totalEpisodes && entry.totalEpisodes > 0
      ? Math.min(
          100,
          Math.round((entry.episodesWatched / entry.totalEpisodes) * 100),
        )
      : null;

  return {
    ...entry,
    progress,
    episode:
      entry.totalEpisodes === null
        ? `${entry.episodesWatched} eps`
        : `${entry.episodesWatched} / ${entry.totalEpisodes} eps`,
  };
}

function getMangaMediaTitle(
  mediaTitle: MangaMediaTitle | MangaMediaTitle[] | null,
): MangaMediaTitle | null {
  return Array.isArray(mediaTitle) ? mediaTitle[0] ?? null : mediaTitle;
}

function toMangaEntries(records: MangaLibraryRecord[]): MangaEntry[] {
  return records.flatMap((record, index) => {
    const mediaTitle = getMangaMediaTitle(record.media_titles);

    if (!mediaTitle) {
      return [];
    }

    return [
      {
        id: record.id,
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

function toMangaPoster(entry: MangaEntry): MangaPoster {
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

function formatRating(rating: number | null) {
  return rating === null ? null : rating.toFixed(1);
}

function formatUpdatedDate(updatedAt: string) {
  return updatedAt.slice(0, 10);
}

function getStats(
  animeEntries: AnimeEntry[],
  mangaEntries: MangaEntry[],
): Array<{
  label: string;
  value: string;
  change: string;
  icon: LucideIcon;
  color: StatCardColor;
}> {
  return [
    {
      label: "Total Anime",
      value: animeEntries.length.toLocaleString(),
      change: "In your library",
      icon: Tv,
      color: "purple",
    },
    {
      label: "Total Manga",
      value: mangaEntries.length.toLocaleString(),
      change: "In your library",
      icon: BookOpen,
      color: "cyan",
    },
    {
      label: "Episodes Watched",
      value: animeEntries
        .reduce((total, entry) => total + entry.episodesWatched, 0)
        .toLocaleString(),
      change: "From your library",
      icon: CirclePlay,
      color: "pink",
    },
    {
      label: "Chapters Read",
      value: mangaEntries
        .reduce((total, entry) => total + entry.chaptersRead, 0)
        .toLocaleString(),
      change: "From your library",
      icon: Library,
      color: "amber",
    },
  ];
}

export default async function Home() {
  await connection();

  const { records, authenticated, errorMessage, userInitials, userId } =
    await loadAnimeLibrary();
  const mangaState = await loadMangaLibrary(userId);
  const now = new Date();
  const greetingHour = now.getHours();
  const greeting =
    greetingHour < 12
      ? "Good morning"
      : greetingHour < 18
        ? "Good afternoon"
        : "Good evening";
  const formattedDate = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(now);
  const animeEntries = toAnimeEntries(records);
  const posters = animeEntries.map(toPoster);
  const mangaEntries = toMangaEntries(mangaState.records);
  const continueReadingPosters = mangaEntries
    .filter((entry) => entry.status === "Reading")
    .map(toMangaPoster);
  const stats = getStats(animeEntries, mangaEntries);
  const recentEntries = animeEntries.slice(0, 4);
  const libraryStateMessage = errorMessage
    ? errorMessage
    : authenticated
      ? "Your anime library is empty."
      : "Sign in to view your anime library.";
  const mangaLibraryStateMessage = mangaState.errorMessage
    ? mangaState.errorMessage
    : mangaState.authenticated
      ? "No manga are currently marked as Reading."
      : "Sign in to view your manga library.";

  return (
    <main className="min-h-screen overflow-x-hidden bg-ink text-slate-200">
      <div className="flex min-h-screen">
        <aside className="hidden w-[248px] shrink-0 border-r border-white/[0.06] bg-sidebar px-5 py-7 lg:flex lg:flex-col">
          <Logo />
          <DesktopNav animeCount={animeEntries.length} activeLabel="Dashboard" />
          <div className="rounded-2xl border border-purple-400/10 bg-gradient-to-br from-purple-500/15 to-cyan-500/5 p-4">
            <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-lg bg-purple-400/15 text-purple-300"><Sparkles className="h-4 w-4" /></div>
            <p className="text-sm font-semibold text-white">Make it yours</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">Curate your next adventure with collections.</p>
            <button className="mt-3 min-h-11 text-xs font-semibold text-purple-300 hover:text-purple-200">Explore collections →</button>
          </div>
          <button className="mt-6 flex items-center gap-3 px-3 text-sm text-slate-500 transition hover:text-slate-200">
            <Settings className="h-[18px] w-[18px]" /> Settings
          </button>
          <LogoutButton className="mt-2 w-full" />
        </aside>

        <section className="min-w-0 flex-1">
          <header className="flex h-[82px] items-center justify-between border-b border-white/[0.06] px-4 sm:px-8 lg:px-10">
            <div className="lg:hidden"><Logo /></div>
             <div className="hidden lg:block">
               <p className="text-sm font-medium text-slate-400">{formattedDate}</p>
               <h1 className="mt-1 text-xl font-semibold text-white">{greeting} <span className="text-purple-400">✦</span></h1>
             </div>
             <div className="flex items-center gap-1 sm:gap-5">
               <div className="hidden w-56 sm:block lg:w-64">
                 <AnimeSearch variant="header" />
               </div>
               <div className="sm:hidden">
                 <AnimeSearch variant="icon" />
               </div>
              <button aria-label="Open menu" className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.05] md:hidden"><Menu className="h-5 w-5" /></button>
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-purple-400/30 bg-gradient-to-br from-purple-500 to-indigo-700 text-sm font-bold text-white shadow-[0_0_15px_rgba(168,85,247,0.25)]" role="img" aria-label="Your account">{userInitials || "ε"}</div>
              <LogoutButton compact />
            </div>
          </header>
          <TabletNav activeLabel="Dashboard" />

          <div className="dashboard-grid min-h-[calc(100vh-82px)] px-4 pb-24 pt-7 sm:px-8 sm:py-9 lg:px-10 lg:pb-9">
            <div className="mx-auto max-w-[1440px]">
              <div className="mb-8 lg:hidden">
                <p className="text-sm font-medium text-slate-400">{formattedDate}</p>
                <h1 className="mt-1 text-xl font-semibold text-white">{greeting} <span className="text-purple-400">✦</span></h1>
              </div>
              <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Your library</p>
                  <h2 className="text-[28px] font-bold leading-tight tracking-tight text-white sm:text-[32px]">Overview</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AnimeSearch />
                  <MangaSearch />
                </div>
              </div>

              <div className="mb-11 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 lg:gap-4">
                {stats.map(({ label, value, change, icon, color }) => (
                  <StatCard key={label} label={label} value={value} change={change} icon={icon} color={color} />
                ))}
              </div>

              <section className="mb-11">
                <SectionHeading eyebrow="Pick up where you left off" title="Continue Watching" action="View all" />
                {posters.length > 0 ? (
                  <div className="flex snap-x gap-4 overflow-x-auto pb-4 scrollbar-none sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 md:grid-cols-3 lg:grid-cols-4">
                    {posters.map((poster) => (
                      <MediaCard
                        key={poster.id}
                        progressCaption="Episodes"
                        showPlayButton={true}
                        item={{
                          id: poster.id,
                          title: poster.title,
                          coverImageUrl: poster.coverImageUrl,
                          status: poster.status,
                          progressLabel: poster.episode,
                          progress: poster.progress,
                          progressUnavailableText: "Total episodes unavailable",
                          rating: poster.rating,
                          color: poster.color,
                          symbol: poster.symbol,
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <LibraryState message={libraryStateMessage} hint="Add an anime to see it here." />
                )}
              </section>

              <section className="mb-11">
                <SectionHeading eyebrow="Your manga shelf" title="Continue Reading" />
                {continueReadingPosters.length > 0 ? (
                  <div className="flex snap-x gap-4 overflow-x-auto pb-4 scrollbar-none sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 md:grid-cols-3 lg:grid-cols-4">
                    {continueReadingPosters.map((poster) => (
                      <MediaCard
                        key={poster.id}
                        progressCaption="Chapters"
                        showPlayButton={false}
                        item={{
                          id: poster.id,
                          title: poster.title,
                          coverImageUrl: poster.coverImageUrl,
                          status: poster.status,
                          progressLabel: poster.chapter,
                          progress: poster.progress,
                          progressUnavailableText: "Total chapters unavailable",
                          rating: poster.rating,
                          color: poster.color,
                          symbol: poster.symbol,
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <LibraryState
                    message={mangaLibraryStateMessage}
                    hint={
                      mangaState.authenticated && !mangaState.errorMessage
                        ? "Add a manga and mark it as Reading to see it here."
                        : undefined
                    }
                  />
                )}
              </section>

              <section>
                <SectionHeading eyebrow="Fresh from your library" title="Recently Updated Anime" action="View history" />
                {recentEntries.length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {recentEntries.map((entry) => {
                      const poster = toPoster(entry);
                      const rating = formatRating(entry.rating);

                      return (
                        <article key={entry.id} className="group flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-panel p-3 transition hover:border-purple-400/30 hover:bg-panel-hover">
                          <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-xl bg-well">
                            <CoverImage
                              src={entry.coverImageUrl}
                              alt={`${entry.title} cover`}
                              fallbackSymbol={entry.symbol}
                              fallbackClassName={entry.color}
                              className="absolute inset-0"
                            />
                            <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex items-center gap-2">
                              <span className="text-xs font-semibold tracking-widest text-purple-300">ANIME</span>
                              <span className="h-1 w-1 rounded-full bg-slate-700" />
                            </div>
                            <h3 className="truncate text-base font-semibold text-slate-200">{entry.title}</h3>
                            <p className="mt-1 truncate text-xs text-slate-400">
                              {poster.episode} • {entry.status}
                            </p>
                            <p className="mt-1 truncate text-xs text-slate-500">
                              Updated {formatUpdatedDate(entry.updatedAt)}
                              {rating ? ` • ★ ${rating}` : ""}
                            </p>
                          </div>
                          <button aria-label={`More options for ${entry.title}`} className="flex h-11 w-11 shrink-0 items-center justify-center self-start rounded-lg text-slate-500 hover:bg-white/[0.05] hover:text-slate-300"><MoreHorizontal className="h-4 w-4" /></button>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <LibraryState message="No recently updated anime yet." hint="Add an anime to see it here." />
                )}
              </section>
              <footer className="mt-12 flex items-center justify-between border-t border-white/[0.06] py-6 text-xs text-slate-500"><span>PROJECT EPSILON • Your story, organized.</span><span className="hidden sm:block">v1.0.0</span></footer>
            </div>
          </div>
          <MobileNav activeLabel="Dashboard" />
        </section>
      </div>
    </main>
  );
}

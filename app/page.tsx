import type { LucideIcon } from "lucide-react";
import { connection } from "next/server";
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronRight,
  CirclePlay,
  Compass,
  LayoutDashboard,
  Library,
  Menu,
  MoreHorizontal,
  Play,
  Settings,
  Sparkles,
  Tv,
} from "lucide-react";
import { CoverImage } from "./components/cover-image";
import { AnimeSearch } from "./components/anime-search";
import { LogoutButton } from "./components/logout-button";
import { createClient } from "../lib/supabase/server";

type NavItem = {
  label: string;
  icon: LucideIcon;
  active?: boolean;
};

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
};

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
      };
    }

    if (!user) {
      return {
        records: [],
        authenticated: false,
        errorMessage: null,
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
      };
    }

    return {
      records: (data ?? []) as unknown as AnimeLibraryRecord[],
      authenticated: true,
      errorMessage: null,
    };
  } catch {
    return {
      records: [],
      authenticated: false,
      errorMessage: "We could not load your anime library. Please try again.",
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

function formatRating(rating: number | null) {
  return rating === null ? null : rating.toFixed(1);
}

function formatUpdatedDate(updatedAt: string) {
  return updatedAt.slice(0, 10);
}

function getStats(animeEntries: AnimeEntry[]) {
  return [
    {
      label: "Total Anime",
      value: animeEntries.length.toLocaleString(),
      change: "In your library",
      icon: Tv,
      color: "purple",
    },
    { label: "Total Manga", value: "76", change: "+8 this year", icon: BookOpen, color: "cyan" },
    {
      label: "Episodes Watched",
      value: animeEntries
        .reduce((total, entry) => total + entry.episodesWatched, 0)
        .toLocaleString(),
      change: "From your library",
      icon: CirclePlay,
      color: "pink",
    },
    { label: "Chapters Read", value: "9,416", change: "+186 this month", icon: Library, color: "amber" },
  ];
}

const navigation: NavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, active: true },
  { label: "Anime", icon: Tv },
  { label: "Manga", icon: BookOpen },
  { label: "Discover", icon: Compass },
  { label: "Collections", icon: Library },
  { label: "Statistics", icon: BarChart3 },
  { label: "Calendar", icon: CalendarDays },
];


function Logo() {
  return (
    <div className="flex items-center gap-3">
      <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-purple-500 shadow-[0_0_24px_rgba(168,85,247,0.45)]">
        <span className="text-xl font-bold leading-none text-white">ε</span>
        <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-cyan-300" />
      </div>
      <div>
        <p className="text-[14px] font-bold tracking-[0.06em] text-white sm:text-[17px] sm:tracking-[0.12em]">PROJECT EPSILON</p>
        <p className="text-xs font-medium tracking-[0.18em] text-purple-300">ANIME / MANGA</p>
      </div>
    </div>
  );
}

function SectionHeading({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: string }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="mb-1 text-xs font-semibold uppercase tracking-[0.18em] text-purple-300">{eyebrow}</p>}
        <h2 className="text-[21px] font-semibold leading-tight tracking-tight text-white sm:text-2xl">{title}</h2>
      </div>
      {action && (
        <button className="group flex min-h-11 items-center gap-1 text-sm font-medium text-slate-400 transition hover:text-purple-300">
          {action}
          <ChevronRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
        </button>
      )}
    </div>
  );
}

function PosterCard({ poster }: { poster: Poster }) {
  const rating = formatRating(poster.rating);

  return (
    <article className="group min-w-[min(72vw,240px)] shrink-0 sm:min-w-0 sm:shrink">
      <div className="relative aspect-[2/3] overflow-hidden rounded-2xl bg-[#171522] shadow-lg transition duration-300 group-hover:-translate-y-1 group-hover:shadow-[0_16px_38px_rgba(124,58,237,0.25)]">
        <CoverImage
          src={poster.coverImageUrl}
          alt={`${poster.title} cover`}
          fallbackSymbol={poster.symbol}
          fallbackClassName={poster.color}
          className="absolute inset-0"
        />
        <div className="absolute inset-0 z-10 bg-[radial-gradient(circle_at_75%_20%,rgba(255,255,255,0.2),transparent_28%),linear-gradient(145deg,transparent_40%,rgba(0,0,0,0.42))]" />
        <div className="absolute -right-4 top-6 z-20 text-[100px] font-black leading-none text-white/10">{poster.symbol}</div>
        <div className="absolute left-3 top-3 z-20 rounded-full border border-white/20 bg-black/20 px-2 py-1 text-xs font-semibold tracking-wider text-white/80 backdrop-blur-sm sm:left-4 sm:top-4">
          {poster.episode}
        </div>
        <div className="absolute bottom-4 left-4 right-4 z-20">
          <p className="text-xs uppercase tracking-[0.08em] text-cyan-200">{poster.status}</p>
          <h3 className="mt-1 text-base font-bold leading-tight text-white sm:text-lg">{poster.title}</h3>
        </div>
        <button aria-label={`Play ${poster.title}`} className="absolute right-3 top-3 z-30 flex h-11 w-11 translate-y-1 items-center justify-center rounded-full bg-white text-slate-950 opacity-0 shadow-lg transition group-hover:translate-y-0 group-hover:opacity-100">
          <Play className="ml-0.5 h-4 w-4 fill-current" />
        </button>
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
        <span>Episodes</span>
        <span className="font-semibold text-slate-300">
          {poster.episode}
        </span>
      </div>
      {poster.progress === null ? (
        <p className="mt-2 text-xs text-slate-500">Total episodes unavailable</p>
      ) : (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-purple-500 to-cyan-400"
            style={{ width: `${poster.progress}%` }}
          />
        </div>
      )}
      {rating && (
        <p className="mt-2 text-xs font-medium text-amber-300">★ {rating}</p>
      )}
    </article>
  );
}

function AnimeLibraryState({ message }: { message: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-[#12121b] px-5 py-10 text-center sm:px-8">
      <p className="text-sm font-medium text-slate-300">{message}</p>
      <p className="mt-2 text-sm text-slate-500">
        Add an anime to see it here.
      </p>
    </div>
  );
}

export default async function Home() {
  await connection();

  const { records, authenticated, errorMessage } = await loadAnimeLibrary();
  const animeEntries = toAnimeEntries(records);
  const posters = animeEntries.map(toPoster);
  const stats = getStats(animeEntries);
  const recentEntries = animeEntries.slice(0, 4);
  const libraryStateMessage = errorMessage
    ? errorMessage
    : authenticated
      ? "Your anime library is empty."
      : "Sign in to view your anime library.";

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#0b0b11] text-slate-200">
      <div className="flex min-h-screen">
        <aside className="hidden w-[248px] shrink-0 border-r border-white/[0.06] bg-[#101018] px-5 py-7 lg:flex lg:flex-col">
          <Logo />
          <nav className="mt-12 flex-1 space-y-1" aria-label="Main navigation">
            <p className="mb-4 px-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Workspace</p>
            {navigation.map(({ label, icon: Icon, active }) => (
              <button key={label} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm transition ${active ? "bg-purple-500/15 font-semibold text-purple-200 shadow-[inset_2px_0_0_#a855f7]" : "text-slate-500 hover:bg-white/[0.04] hover:text-slate-200"}`}>
                <Icon className={`h-[18px] w-[18px] ${active ? "text-purple-400" : ""}`} />
                {label}
                {label === "Anime" && <span className="ml-auto rounded-full bg-purple-500/15 px-2 py-0.5 text-xs text-purple-300">{animeEntries.length}</span>}
              </button>
            ))}
          </nav>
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
               <p className="text-sm font-medium text-slate-400">Monday, October 21, 2024</p>
               <h1 className="mt-1 text-xl font-semibold text-white">Good evening, Alex <span className="text-purple-400">✦</span></h1>
             </div>
             <div className="flex items-center gap-1 sm:gap-5">
               <div className="hidden w-56 sm:block lg:w-64">
                 <AnimeSearch variant="header" />
               </div>
               <div className="sm:hidden">
                 <AnimeSearch variant="icon" />
               </div>
              <button aria-label="Open menu" className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.05] md:hidden"><Menu className="h-5 w-5" /></button>
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-purple-400/30 bg-gradient-to-br from-purple-500 to-indigo-700 text-sm font-bold text-white shadow-[0_0_15px_rgba(168,85,247,0.25)]">AK</div>
              <LogoutButton compact />
            </div>
          </header>
          <nav className="hidden items-center gap-1 overflow-x-auto border-b border-white/[0.06] bg-[#101018] px-6 py-2 md:flex lg:hidden" aria-label="Tablet navigation">
            {navigation.map(({ label, icon: Icon, active }) => (
              <button key={label} className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-medium transition ${active ? "bg-purple-500/15 text-purple-200" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"}`}>
                <Icon className="h-[18px] w-[18px]" />
                {label}
              </button>
            ))}
          </nav>

          <div className="dashboard-grid min-h-[calc(100vh-82px)] px-4 pb-24 pt-7 sm:px-8 sm:py-9 lg:px-10 lg:pb-9">
            <div className="mx-auto max-w-[1440px]">
              <div className="mb-8 lg:hidden">
                <p className="text-sm font-medium text-slate-400">Monday, October 21, 2024</p>
                <h1 className="mt-1 text-xl font-semibold text-white">Good evening, Alex <span className="text-purple-400">✦</span></h1>
              </div>
              <div className="mb-9 flex items-end justify-between gap-4">
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Your library</p>
                  <h2 className="text-[28px] font-bold leading-tight tracking-tight text-white sm:text-[32px]">Overview</h2>
                </div>
                <AnimeSearch />
              </div>

              <div className="mb-11 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 lg:gap-4">
                {stats.map(({ label, value, change, icon: Icon, color }) => (
                  <div key={label} className="stat-card relative overflow-hidden rounded-2xl border border-white/[0.07] bg-[#12121b] p-4 sm:p-5">
                    <div className={`mb-5 flex h-9 w-9 items-center justify-center rounded-xl ${color === "purple" ? "bg-purple-500/15 text-purple-300" : color === "cyan" ? "bg-cyan-400/10 text-cyan-300" : color === "pink" ? "bg-pink-400/10 text-pink-300" : "bg-amber-300/10 text-amber-300"}`}><Icon className="h-[18px] w-[18px]" /></div>
                    <p className="text-xs font-medium text-slate-400">{label}</p>
                    <div className="mt-1 flex flex-wrap items-baseline gap-2"><p className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{value}</p><span className="text-xs font-medium text-emerald-400">{change}</span></div>
                    <div className={`absolute -bottom-10 -right-8 h-24 w-24 rounded-full blur-2xl ${color === "purple" ? "bg-purple-500/10" : color === "cyan" ? "bg-cyan-400/10" : "bg-pink-400/10"}`} />
                  </div>
                ))}
              </div>

              <section className="mb-11">
                <SectionHeading eyebrow="Pick up where you left off" title="Continue Watching" action="View all" />
                {posters.length > 0 ? (
                  <div className="flex snap-x gap-4 overflow-x-auto pb-4 scrollbar-none sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 md:grid-cols-3 lg:grid-cols-4">
                    {posters.map((poster) => <PosterCard key={poster.id} poster={poster} />)}
                  </div>
                ) : (
                  <AnimeLibraryState message={libraryStateMessage} />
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
                        <article key={entry.id} className="group flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-[#12121b] p-3 transition hover:border-purple-400/30 hover:bg-[#161522]">
                          <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-xl bg-[#171522]">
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
                  <AnimeLibraryState message="No recently updated anime yet." />
                )}
              </section>
              <footer className="mt-12 flex items-center justify-between border-t border-white/[0.06] py-6 text-xs text-slate-500"><span>PROJECT EPSILON • Your story, organized.</span><span className="hidden sm:block">v1.0.0</span></footer>
            </div>
          </div>
          <nav className="fixed inset-x-3 bottom-3 z-20 flex items-center justify-around rounded-2xl border border-white/[0.09] bg-[#171621]/95 px-2 py-2 shadow-2xl backdrop-blur-xl md:hidden" aria-label="Mobile navigation">
            {navigation.slice(0, 5).map(({ label, icon: Icon, active }) => (
              <button key={label} className={`flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium ${active ? "bg-purple-500/15 text-purple-300" : "text-slate-500"}`}>
                <Icon className="h-[17px] w-[17px]" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </nav>
        </section>
      </div>
    </main>
  );
}

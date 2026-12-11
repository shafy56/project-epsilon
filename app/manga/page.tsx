import { connection } from "next/server";
import { Logo } from "../components/logo";
import { LogoutButton } from "../components/logout-button";
import { MangaSearch } from "../components/manga-search";
import { MediaCard } from "../components/media-card";
import { LibraryState } from "../components/library-state";
import { SectionHeading } from "../components/section-heading";
import {
  DesktopNav,
  MobileNav,
  TabletNav,
} from "../components/navigation";
import { createClient } from "../../lib/supabase/server";
import {
  fetchAnimeLibraryCount,
  fetchMangaLibrary,
  toMangaEntries,
  toMangaPoster,
  type MangaLibraryRecord,
} from "../../lib/manga-library";

const STATUS_ORDER = [
  "Reading",
  "Plan to Read",
  "Completed",
  "On Hold",
  "Dropped",
] as const;

type MangaPageState = {
  records: MangaLibraryRecord[];
  authenticated: boolean;
  errorMessage: string | null;
  animeCount?: number;
};

async function loadMangaLibrary(): Promise<MangaPageState> {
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
        errorMessage:
          "We could not verify your session. Please sign in again.",
      };
    }

    if (!user) {
      return {
        records: [],
        authenticated: false,
        errorMessage: null,
      };
    }

    const [{ records, errorMessage }, animeCount] = await Promise.all([
      fetchMangaLibrary(user.id),
      fetchAnimeLibraryCount(user.id),
    ]);

    return {
      records,
      authenticated: true,
      errorMessage,
      animeCount,
    };
  } catch {
    return {
      records: [],
      authenticated: false,
      errorMessage:
        "We could not load your manga library. Please try again.",
    };
  }
}

export default async function MangaLibraryPage() {
  await connection();

  const mangaState = await loadMangaLibrary();
  const formattedDate = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date());
  const mangaEntries = toMangaEntries(mangaState.records);
  const posters = mangaEntries.map(toMangaPoster);
  const groupedPosters = STATUS_ORDER.map((status) => ({
    status,
    posters: posters.filter((poster) => poster.status === status),
  }));
  const stateMessage = mangaState.errorMessage
    ? mangaState.errorMessage
    : mangaState.authenticated
      ? "Your manga library is empty."
      : "Sign in to view your manga library.";

  return (
    <main className="min-h-screen overflow-x-hidden bg-ink text-slate-200">
      <div className="flex min-h-screen">
        <aside className="hidden w-[248px] shrink-0 border-r border-white/[0.06] bg-sidebar px-5 py-7 lg:flex lg:flex-col">
          <Logo />
          <DesktopNav animeCount={mangaState.animeCount} activeLabel="Manga" />
          <LogoutButton className="mt-2 w-full" />
        </aside>

        <section className="min-w-0 flex-1">
          <header className="flex h-[82px] items-center justify-between border-b border-white/[0.06] px-4 sm:px-8 lg:px-10">
            <div className="lg:hidden">
              <Logo />
            </div>
            <div className="hidden lg:block">
              <p className="text-sm font-medium text-slate-400">
                {formattedDate}
              </p>
              <p className="mt-1 text-xl font-semibold text-white">
                Manga Library
              </p>
            </div>
            <div className="flex items-center gap-3">
              <LogoutButton compact />
            </div>
          </header>
          <TabletNav activeLabel="Manga" />

          <div className="dashboard-grid min-h-[calc(100vh-82px)] px-4 pb-24 pt-7 sm:px-8 sm:py-9 lg:px-10 lg:pb-9">
            <div className="mx-auto max-w-[1440px]">
              <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                    Your library
                  </p>
                  <h1 className="text-[28px] font-bold leading-tight tracking-tight text-white sm:text-[32px]">
                    Manga Library
                  </h1>
                </div>
                <MangaSearch />
              </div>

              {mangaState.errorMessage || !mangaState.authenticated ? (
                <LibraryState
                  message={stateMessage}
                  hint={
                    mangaState.authenticated && !mangaState.errorMessage
                      ? "Add a manga to see it here."
                      : undefined
                  }
                />
              ) : mangaEntries.length === 0 ? (
                <LibraryState
                  message="Your manga library is empty."
                  hint="Add a manga to see it here."
                />
              ) : (
                groupedPosters.map(({ status, posters: groupPosters }) => (
                  <section key={status} className="mb-11">
                    <div className="flex items-end justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <SectionHeading
                          eyebrow="Your manga shelf"
                          title={status}
                        />
                      </div>
                      <p className="mb-5 shrink-0 text-sm font-medium text-slate-500">
                        {groupPosters.length}{" "}
                        {groupPosters.length === 1 ? "title" : "titles"}
                      </p>
                    </div>
                    {groupPosters.length > 0 ? (
                      <div className="flex snap-x gap-4 overflow-x-auto pb-4 scrollbar-none sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 md:grid-cols-3 lg:grid-cols-4">
                        {groupPosters.map((poster) => (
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
                              progressUnavailableText:
                                "Total chapters unavailable",
                              rating: poster.rating,
                              color: poster.color,
                              symbol: poster.symbol,
                            }}
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="rounded-2xl border border-white/[0.07] bg-panel px-5 py-6 text-sm text-slate-500">
                        No manga marked as {status} yet.
                      </p>
                    )}
                  </section>
                ))
              )}

              <footer className="mt-12 flex items-center justify-between border-t border-white/[0.06] py-6 text-xs text-slate-500">
                <span>PROJECT EPSILON • Your story, organized.</span>
                <span className="hidden sm:block">v1.0.0</span>
              </footer>
            </div>
          </div>
          <MobileNav activeLabel="Manga" />
        </section>
      </div>
    </main>
  );
}

import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "../../components/logo";
import { LogoutButton } from "../../components/logout-button";
import { MangaDetails } from "../../components/manga-details";
import {
  DesktopNav,
  MobileNav,
  TabletNav,
} from "../../components/navigation";
import { createClient } from "../../../lib/supabase/server";
import { fetchAnimeLibraryCount } from "../../../lib/manga-library";

type MangaDetailsTitle = {
  title: string;
  title_native: string | null;
  description: string | null;
  cover_image_url: string | null;
  total_chapters: number | null;
  metadata: unknown;
};

type MangaDetailsRecord = {
  id: string;
  title_id: string;
  status: string;
  chapters_read: number;
  rating: number | null;
  started_at: string | null;
  completed_at: string | null;
  media_titles: MangaDetailsTitle | MangaDetailsTitle[] | null;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getRecordValue(
  metadata: unknown,
  key: string,
): unknown {
  if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) {
    return null;
  }
  return (metadata as Record<string, unknown>)[key] ?? null;
}

function parseGenres(metadata: unknown): string[] {
  const genres = getRecordValue(metadata, "genres");
  if (!Array.isArray(genres)) {
    return [];
  }
  const validGenres = genres
    .filter(
      (genre): genre is string =>
        typeof genre === "string" && genre.trim().length > 0,
    )
    .map((genre) => genre.trim());

  return [...new Set(validGenres)];
}

function parseFormat(metadata: unknown): string | null {
  const providerType = getRecordValue(metadata, "provider_type");
  return typeof providerType === "string" && providerType.trim().length > 0
    ? providerType.trim()
    : null;
}

function parseYear(metadata: unknown): number | null {
  const year = getRecordValue(metadata, "year");

  if (typeof year === "number") {
    return Number.isSafeInteger(year) && year > 0 ? year : null;
  }

  if (typeof year !== "string") {
    return null;
  }

  const trimmedYear = year.trim();
  if (!/^\d+$/.test(trimmedYear)) {
    return null;
  }

  const parsedYear = Number(trimmedYear);
  return Number.isSafeInteger(parsedYear) && parsedYear > 0
    ? parsedYear
    : null;
}

function getDetailsTitle(
  mediaTitle: MangaDetailsTitle | MangaDetailsTitle[] | null,
): MangaDetailsTitle | null {
  return Array.isArray(mediaTitle) ? mediaTitle[0] ?? null : mediaTitle;
}

export default async function MangaDetailsPage({
  params,
}: {
  params: Promise<{ titleId: string }>;
}) {
  await connection();

  const { titleId } = await params;

  if (!UUID_PATTERN.test(titleId)) {
    notFound();
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect(`/login?next=${encodeURIComponent(`/manga/${titleId}`)}`);
  }

  const { data, error } = await supabase
    .from("manga_library")
    .select(
      "id, title_id, status, chapters_read, rating, started_at, completed_at, media_titles ( title, title_native, description, cover_image_url, total_chapters, metadata )",
    )
    .eq("user_id", user.id)
    .eq("title_id", titleId)
    .maybeSingle();

  if (error || !data) {
    notFound();
  }

  const record = data as unknown as MangaDetailsRecord;
  const mediaTitle = getDetailsTitle(record.media_titles);

  if (!mediaTitle) {
    notFound();
  }

  const animeCount = await fetchAnimeLibraryCount(user.id);

  const hasKnownTotal =
    mediaTitle.total_chapters !== null && mediaTitle.total_chapters > 0;
  const progress = hasKnownTotal
    ? Math.min(
        100,
        Math.round((record.chapters_read / mediaTitle.total_chapters!) * 100),
      )
    : null;

  return (
    <main className="min-h-screen overflow-x-hidden bg-ink text-slate-200">
      <div className="flex min-h-screen">
        <aside className="hidden w-[248px] shrink-0 border-r border-white/[0.06] bg-sidebar px-5 py-7 lg:flex lg:flex-col">
          <Logo />
          <DesktopNav animeCount={animeCount} activeLabel="Manga" />
          <LogoutButton className="mt-2 w-full" />
        </aside>

        <section className="min-w-0 flex-1">
          <header className="flex h-[82px] items-center justify-between border-b border-white/[0.06] px-4 sm:px-8 lg:px-10">
            <div className="lg:hidden">
              <Logo />
            </div>
            <div className="hidden lg:block">
              <p className="text-sm font-medium text-slate-400">
                Manga Library
              </p>
              <p className="mt-1 text-xl font-semibold text-white">
                Manga Details
              </p>
            </div>
            <LogoutButton compact />
          </header>
          <TabletNav activeLabel="Manga" />

          <div className="dashboard-grid min-h-[calc(100vh-82px)] px-4 pb-24 pt-7 sm:px-8 sm:py-9 lg:px-10 lg:pb-9">
            <div className="mx-auto max-w-[1440px]">
              <Link
                href="/manga"
                className="mb-6 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-400 transition hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Manga Library
              </Link>

              <MangaDetails
                manga={{
                  title: mediaTitle.title,
                  titleNative: mediaTitle.title_native,
                  coverImageUrl: mediaTitle.cover_image_url ?? undefined,
                  status: record.status,
                  format: parseFormat(mediaTitle.metadata),
                  year: parseYear(mediaTitle.metadata),
                  totalChapters: mediaTitle.total_chapters,
                  chaptersRead: record.chapters_read,
                  progress,
                  chapterLabel: hasKnownTotal
                    ? `${record.chapters_read} / ${mediaTitle.total_chapters} ch`
                    : `${record.chapters_read} ch`,
                  rating: record.rating,
                  startedAt: record.started_at,
                  completedAt: record.completed_at,
                  synopsis: mediaTitle.description,
                  genres: parseGenres(mediaTitle.metadata),
                }}
              />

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

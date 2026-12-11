import { CoverImage } from "./cover-image";
import { ProgressBar } from "./progress-bar";

export type MangaDetailsData = {
  title: string;
  titleNative: string | null;
  coverImageUrl?: string;
  status: string;
  format: string | null;
  year: number | null;
  totalChapters: number | null;
  chaptersRead: number;
  progress: number | null;
  chapterLabel: string;
  rating: number | null;
  startedAt: string | null;
  completedAt: string | null;
  synopsis: string | null;
  genres: string[];
};

const fallbackColors = [
  "from-[#261650] via-[#542d86] to-[#0f172f]",
  "from-[#164d5b] via-[#217b82] to-[#10283c]",
  "from-[#5b1d40] via-[#9b3c60] to-[#24152e]",
  "from-[#594118] via-[#ac7a2e] to-[#2c1e25]",
];

function formatValue(value: string | number | null) {
  return value ?? "Not available";
}

function formatDate(value: string | null) {
  return value ? value.slice(0, 10) : "Not available";
}

function getFallbackIndex(title: string) {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash += title.charCodeAt(i);
  }
  return hash % fallbackColors.length;
}

export function MangaDetails({ manga }: { manga: MangaDetailsData }) {
  const rating =
    manga.rating === null ? "Not rated" : manga.rating.toFixed(1);
  const synopsis =
    manga.synopsis && manga.synopsis.trim().length > 0
      ? manga.synopsis
      : null;

  return (
    <div>
      <div className="grid gap-6 sm:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
        <div className="relative mx-auto aspect-[2/3] w-full max-w-[280px] overflow-hidden rounded-2xl bg-well shadow-lg sm:mx-0">
          <CoverImage
            src={manga.coverImageUrl}
            alt={`${manga.title} cover`}
            fallbackSymbol={
              manga.title.trim().charAt(0).toUpperCase() || "ε"
            }
            fallbackClassName={
              fallbackColors[getFallbackIndex(manga.title)]
            }
            className="absolute inset-0"
          />
        </div>

        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
            Manga details
          </p>
          <h1 className="mt-2 text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl">
            {manga.title}
          </h1>
          {manga.titleNative && manga.titleNative !== manga.title && (
            <p className="mt-2 text-sm text-slate-400">{manga.titleNative}</p>
          )}

          <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-300">
            <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
              Format: {formatValue(manga.format)}
            </span>
            <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
              Year: {formatValue(manga.year)}
            </span>
            <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
              Total chapters: {formatValue(manga.totalChapters)}
            </span>
            <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
              Status: {manga.status}
            </span>
          </div>

          <div className="mt-6 rounded-2xl border border-white/[0.07] bg-panel p-4 sm:p-5">
            <div className="flex items-center justify-between gap-4 text-xs">
              <span className="font-medium text-slate-400">Chapters</span>
              <span className="font-semibold text-slate-200">
                {manga.chapterLabel}
              </span>
            </div>
            <ProgressBar
              progress={manga.progress}
              unavailableText="Total chapters unavailable"
            />
            <dl className="mt-5 grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Your rating
                </dt>
                <dd className="mt-1 font-medium text-slate-200">
                  {manga.rating === null ? rating : `★ ${rating}`}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Started</dt>
                <dd className="mt-1 font-medium text-slate-200">
                  {formatDate(manga.startedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Completed
                </dt>
                <dd className="mt-1 font-medium text-slate-200">
                  {formatDate(manga.completedAt)}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      <div className="mt-8 border-t border-white/[0.07] pt-6">
        <h2 className="text-base font-semibold text-white">Synopsis</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          {synopsis ?? "No synopsis is available for this title."}
        </p>

        <h2 className="mt-6 text-base font-semibold text-white">Genres</h2>
        {manga.genres.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {manga.genres.map((genre) => (
              <span
                key={genre}
                className="rounded-full bg-purple-400/10 px-2.5 py-1 text-xs text-purple-200"
              >
                {genre}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-slate-500">No genres available.</p>
        )}
      </div>
    </div>
  );
}

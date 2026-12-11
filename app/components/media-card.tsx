import { Play } from "lucide-react";
import { CoverImage } from "./cover-image";
import { ProgressBar } from "./progress-bar";

export type MediaCardItem = {
  id: string;
  title: string;
  coverImageUrl?: string;
  status: string;
  progressLabel: string;
  progress: number | null;
  progressUnavailableText: string;
  rating: number | null;
  color: string;
  symbol: string;
};

function formatRating(rating: number | null) {
  return rating === null ? null : rating.toFixed(1);
}

export function MediaCard({
  item,
  progressCaption,
  showPlayButton,
}: {
  item: MediaCardItem;
  progressCaption: string;
  showPlayButton: boolean;
}) {
  const rating = formatRating(item.rating);

  return (
    <article className="group min-w-[min(72vw,240px)] shrink-0 sm:min-w-0 sm:shrink">
      <div className="relative aspect-[2/3] overflow-hidden rounded-2xl bg-well shadow-lg transition duration-300 group-hover:-translate-y-1 group-hover:shadow-[0_16px_38px_rgba(124,58,237,0.25)]">
        <CoverImage
          src={item.coverImageUrl}
          alt={`${item.title} cover`}
          fallbackSymbol={item.symbol}
          fallbackClassName={item.color}
          className="absolute inset-0"
        />
        <div className="absolute inset-0 z-10 bg-[radial-gradient(circle_at_75%_20%,rgba(255,255,255,0.2),transparent_28%),linear-gradient(145deg,transparent_40%,rgba(0,0,0,0.42))]" />
        <div className="absolute left-3 top-3 z-20 rounded-full border border-white/20 bg-black/20 px-2 py-1 text-xs font-semibold tracking-wider text-white/80 backdrop-blur-sm sm:left-4 sm:top-4">
          {item.progressLabel}
        </div>
        <div className="absolute bottom-4 left-4 right-4 z-20">
          <p className="text-xs uppercase tracking-[0.08em] text-cyan-200">{item.status}</p>
          <h3 className="mt-1 text-base font-bold leading-tight text-white sm:text-lg">{item.title}</h3>
        </div>
        {showPlayButton && (
          <button aria-label={`Play ${item.title}`} className="absolute right-3 top-3 z-30 flex h-11 w-11 translate-y-1 items-center justify-center rounded-full bg-white text-slate-950 opacity-0 shadow-lg transition group-hover:translate-y-0 group-hover:opacity-100">
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          </button>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
        <span>{progressCaption}</span>
        <span className="font-semibold text-slate-300">
          {item.progressLabel}
        </span>
      </div>
      <ProgressBar
        progress={item.progress}
        unavailableText={item.progressUnavailableText}
      />
      {rating && (
        <p className="mt-2 text-xs font-medium text-amber-300">★ {rating}</p>
      )}
    </article>
  );
}

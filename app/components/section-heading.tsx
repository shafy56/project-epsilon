import { ChevronRight } from "lucide-react";

export function SectionHeading({
  eyebrow,
  title,
  action,
}: {
  eyebrow?: string;
  title: string;
  action?: string;
}) {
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

import type { LucideIcon } from "lucide-react";

export type StatCardColor = "purple" | "cyan" | "pink" | "amber";

const statColorClasses: Record<StatCardColor, string> = {
  purple: "bg-purple-500/15 text-purple-300",
  cyan: "bg-cyan-400/10 text-cyan-300",
  pink: "bg-pink-400/10 text-pink-300",
  amber: "bg-amber-300/10 text-amber-300",
};

export function StatCard({
  label,
  value,
  change,
  icon: Icon,
  color,
}: {
  label: string;
  value: string;
  change: string;
  icon: LucideIcon;
  color: StatCardColor;
}) {
  return (
    <div className="stat-card relative overflow-hidden rounded-2xl border border-white/[0.07] bg-panel p-4 sm:p-5">
      <div className={`mb-5 flex h-9 w-9 items-center justify-center rounded-xl ${statColorClasses[color]}`}><Icon className="h-[18px] w-[18px]" /></div>
      <p className="text-xs font-medium text-slate-400">{label}</p>
      <div className="mt-1 flex flex-wrap items-baseline gap-2"><p className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{value}</p><span className="text-xs font-medium text-emerald-400">{change}</span></div>
    </div>
  );
}

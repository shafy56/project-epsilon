import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  Compass,
  LayoutDashboard,
  Library,
  Tv,
} from "lucide-react";

export type NavItem = {
  label: string;
  icon: LucideIcon;
  href?: string;
};

export const navigation: NavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/" },
  { label: "Anime", icon: Tv },
  { label: "Manga", icon: BookOpen, href: "/manga" },
  { label: "Discover", icon: Compass },
  { label: "Collections", icon: Library },
  { label: "Statistics", icon: BarChart3 },
  { label: "Calendar", icon: CalendarDays },
];

export function DesktopNav({
  animeCount,
  activeLabel,
}: {
  animeCount?: number;
  activeLabel?: string;
}) {
  return (
    <nav className="mt-12 flex-1 space-y-1" aria-label="Main navigation">
      <p className="mb-4 px-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Workspace</p>
      {navigation.map(({ label, icon: Icon, href }) => {
        const active = label === activeLabel;
        const className = `flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm transition ${active ? "bg-purple-500/15 font-semibold text-purple-200 shadow-[inset_2px_0_0_#a855f7]" : "text-slate-500 hover:bg-white/[0.04] hover:text-slate-200"}`;
        const content = (
          <>
            <Icon className={`h-[18px] w-[18px] ${active ? "text-purple-400" : ""}`} />
            {label}
            {label === "Anime" && animeCount !== undefined && <span className="ml-auto rounded-full bg-purple-500/15 px-2 py-0.5 text-xs text-purple-300">{animeCount}</span>}
          </>
        );

        return href ? (
          <Link key={label} href={href} aria-current={active ? "page" : undefined} className={className}>
            {content}
          </Link>
        ) : (
          <button key={label} className={className}>
            {content}
          </button>
        );
      })}
    </nav>
  );
}

export function TabletNav({ activeLabel }: { activeLabel?: string }) {
  return (
    <nav className="hidden items-center gap-1 overflow-x-auto border-b border-white/[0.06] bg-sidebar px-6 py-2 md:flex lg:hidden" aria-label="Tablet navigation">
      {navigation.map(({ label, icon: Icon, href }) => {
        const active = label === activeLabel;
        const className = `flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-medium transition ${active ? "bg-purple-500/15 text-purple-200" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"}`;
        const content = (
          <>
            <Icon className={`h-[18px] w-[18px] ${active ? "text-purple-400" : ""}`} />
            {label}
          </>
        );

        return href ? (
          <Link key={label} href={href} aria-current={active ? "page" : undefined} className={className}>
            {content}
          </Link>
        ) : (
          <button key={label} className={className}>
            {content}
          </button>
        );
      })}
    </nav>
  );
}

export function MobileNav({ activeLabel }: { activeLabel?: string }) {
  return (
    <nav className="fixed inset-x-3 bottom-3 z-20 flex items-center justify-around rounded-2xl border border-white/[0.09] bg-nav/95 px-2 py-2 shadow-2xl backdrop-blur-xl md:hidden" aria-label="Mobile navigation">
      {navigation.slice(0, 5).map(({ label, icon: Icon, href }) => {
        const active = label === activeLabel;
        const className = `flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium ${active ? "bg-purple-500/15 text-purple-300" : "text-slate-500"}`;
        const content = (
          <>
            <Icon className={`h-[17px] w-[17px]`} />
            <span className="truncate">{label}</span>
          </>
        );

        return href ? (
          <Link key={label} href={href} aria-current={active ? "page" : undefined} className={className}>
            {content}
          </Link>
        ) : (
          <button key={label} className={className}>
            {content}
          </button>
        );
      })}
    </nav>
  );
}

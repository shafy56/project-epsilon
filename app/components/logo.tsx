export function Logo() {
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

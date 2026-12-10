export default function Loading() {
  return (
    <main className="min-h-screen overflow-x-hidden bg-[#0b0b11] text-slate-200">
      <div className="flex min-h-screen">
        <aside className="hidden w-[248px] shrink-0 border-r border-white/[0.06] bg-[#101018] px-5 py-7 lg:block">
          <div className="h-9 w-44 animate-pulse rounded-xl bg-white/[0.06]" />
          <div className="mt-14 space-y-3">
            {[1, 2, 3, 4, 5, 6].map((item) => (
              <div
                key={item}
                className="h-11 animate-pulse rounded-xl bg-white/[0.04]"
              />
            ))}
          </div>
        </aside>
        <section className="min-w-0 flex-1">
          <header className="h-[82px] animate-pulse border-b border-white/[0.06] bg-[#0b0b11]" />
          <div className="dashboard-grid min-h-[calc(100vh-82px)] px-4 pb-24 pt-7 sm:px-8 sm:py-9 lg:px-10 lg:pb-9">
            <div className="mx-auto max-w-[1440px]">
              <div className="mb-9">
                <div className="h-3 w-24 animate-pulse rounded bg-white/[0.06]" />
                <div className="mt-3 h-9 w-40 animate-pulse rounded bg-white/[0.06]" />
              </div>
              <div className="mb-11 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 lg:gap-4">
                {[1, 2, 3, 4].map((item) => (
                  <div
                    key={item}
                    className="h-32 animate-pulse rounded-2xl border border-white/[0.07] bg-[#12121b]"
                  />
                ))}
              </div>
              <div className="mb-5 h-8 w-64 animate-pulse rounded bg-white/[0.06]" />
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                {[1, 2, 3, 4].map((item) => (
                  <div
                    key={item}
                    className="aspect-[2/3] animate-pulse rounded-2xl bg-[#171522]"
                  />
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

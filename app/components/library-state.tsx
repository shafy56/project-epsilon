export function LibraryState({
  message,
  hint,
}: {
  message: string;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-panel px-5 py-10 text-center sm:px-8">
      <p className="text-sm font-medium text-slate-300">{message}</p>
      {hint && (
        <p className="mt-2 text-sm text-slate-500">
          {hint}
        </p>
      )}
    </div>
  );
}

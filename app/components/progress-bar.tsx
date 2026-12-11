export function ProgressBar({
  progress,
  unavailableText,
}: {
  progress: number | null;
  unavailableText: string;
}) {
  if (progress === null) {
    return <p className="mt-2 text-xs text-slate-500">{unavailableText}</p>;
  }

  return (
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
      <div
        className="h-full rounded-full bg-gradient-to-r from-purple-500 to-cyan-400"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}

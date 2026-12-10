"use client";

import { useState } from "react";

type CoverImageProps = {
  src?: string;
  alt: string;
  fallbackSymbol: string;
  fallbackClassName: string;
  className?: string;
};

export function CoverImage({
  src,
  alt,
  fallbackSymbol,
  fallbackClassName,
  className = "",
}: CoverImageProps) {
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(
    src ? "loading" : "error",
  );

  return (
    <div className={`relative isolate h-full w-full overflow-hidden ${className}`}>
      {status === "loading" && (
        <div className="absolute inset-0 z-10 animate-pulse bg-slate-800/50" aria-hidden="true" />
      )}
      {status === "error" ? (
        <div
          className={`absolute inset-0 z-20 flex items-center justify-center bg-gradient-to-br ${fallbackClassName}`}
          role="img"
          aria-label={`${alt} cover unavailable`}
        >
          <span className="text-5xl font-black text-white/25">{fallbackSymbol}</span>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 z-0 h-full w-full object-cover"
          onLoad={() => setStatus("loaded")}
          onError={() => setStatus("error")}
        />
      )}
    </div>
  );
}

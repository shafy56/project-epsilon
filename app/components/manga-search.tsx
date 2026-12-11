"use client";

import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  LoaderCircle,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
  type RefObject,
} from "react";
import { useRouter } from "next/navigation";
import type { MangaSearchResult } from "../../lib/manga";
import { CoverImage } from "./cover-image";

const fallbackColors = [
  "from-[#261650] via-[#542d86] to-[#0f172f]",
  "from-[#164d5b] via-[#217b82] to-[#10283c]",
  "from-[#5b1d40] via-[#9b3c60] to-[#24152e]",
];

const SEARCH_DEBOUNCE_MS = 350;
const SEARCH_TIMEOUT_MS = 10_000;
const SEARCH_TIMEOUT_MESSAGE =
  "Manga search timed out after 10 seconds. Please try again.";
const ADD_UNAVAILABLE_MESSAGE =
  "Adding manga is temporarily unavailable. Please try again later.";
const ADD_FALLBACK_MESSAGE =
  "We could not add this manga to your library. Please try again.";

type SearchStatus = "idle" | "loading" | "success" | "error";

function formatValue(value: string | number | null) {
  return value ?? "Not available";
}

function getFallbackSymbol(title: string) {
  return title.trim().charAt(0).toUpperCase() || "ε";
}

function ResultCover({
  manga,
  index,
  className,
}: {
  manga: MangaSearchResult;
  index: number;
  className?: string;
}) {
  return (
    <CoverImage
      src={manga.coverImageUrl ?? undefined}
      alt={`${manga.title} cover`}
      fallbackSymbol={getFallbackSymbol(manga.title)}
      fallbackClassName={fallbackColors[index % fallbackColors.length]}
      className={className}
    />
  );
}

function SearchResultCard({
  manga,
  index,
  onSelect,
}: {
  manga: MangaSearchResult;
  index: number;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-start gap-3 rounded-2xl border border-white/[0.07] bg-panel p-3 text-left transition hover:border-purple-400/30 hover:bg-well"
    >
      <div className="relative h-24 w-16 shrink-0 overflow-hidden rounded-xl bg-well">
        <ResultCover manga={manga} index={index} className="absolute inset-0" />
      </div>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-white">
          {manga.title}
        </span>
        <span className="mt-1 block truncate text-xs text-slate-400">
          {manga.providerName}
        </span>
        <span className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-slate-500">
          <span className="rounded-full bg-white/[0.06] px-2 py-1">
            {formatValue(manga.year)}
          </span>
          <span className="rounded-full bg-white/[0.06] px-2 py-1">
            {formatValue(manga.format)}
          </span>
          <span className="rounded-full bg-white/[0.06] px-2 py-1">
            Chapters: {formatValue(manga.chapterCount)}
          </span>
        </span>
      </span>
    </button>
  );
}

function MangaDetails({
  manga,
  index,
  isAdding,
  isAdded,
  isAlreadyInLibrary,
  addError,
  headingRef,
  onBack,
  onAdd,
}: {
  manga: MangaSearchResult;
  index: number;
  isAdding: boolean;
  isAdded: boolean;
  isAlreadyInLibrary: boolean;
  addError: string | null;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  onBack: () => void;
  onAdd: () => void;
}) {
  const buttonDisabled = isAdding || isAdded || isAlreadyInLibrary;

  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-400 transition hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to results
      </button>

      <div className="grid gap-5 sm:grid-cols-[160px_minmax(0,1fr)]">
        <div className="relative aspect-[2/3] overflow-hidden rounded-2xl bg-well">
          <ResultCover manga={manga} index={index} className="absolute inset-0" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
            Manga details
          </p>
          <h3
            ref={headingRef}
            tabIndex={-1}
            className="mt-2 text-2xl font-bold leading-tight text-white focus:outline-none"
          >
            {manga.title}
          </h3>
          <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-300">
            <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
              Year: {formatValue(manga.year)}
            </span>
            <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
              Format: {formatValue(manga.format)}
            </span>
            <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
              Chapters: {formatValue(manga.chapterCount)}
            </span>
          </div>
          <p className="mt-3 text-xs text-slate-400">
            Source: {manga.providerName}
          </p>
          {manga.providerUrl && (
            <a
              href={manga.providerUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-purple-300 transition hover:text-purple-200"
            >
              View on {manga.providerName}
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
          )}
          <div>
            <button
              type="button"
              onClick={onAdd}
              disabled={buttonDisabled}
              className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-purple-500 px-4 text-sm font-semibold text-white shadow-[0_0_24px_rgba(168,85,247,0.2)] transition hover:bg-purple-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isAlreadyInLibrary ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  In your library
                </>
              ) : isAdded ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Added to library
                </>
              ) : isAdding ? (
                <>
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Adding...
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add to Manga Library
                </>
              )}
            </button>
          </div>
          {addError && (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2.5 text-sm leading-5 text-rose-200"
            >
              {addError}
            </p>
          )}
        </div>
      </div>

      <div className="mt-6 border-t border-white/[0.07] pt-5">
        <h4 className="text-sm font-semibold text-white">Synopsis</h4>
        <p className="mt-2 text-sm leading-6 text-slate-400">
          {manga.synopsis ?? "No synopsis is available for this title."}
        </p>
        <h4 className="mt-5 text-sm font-semibold text-white">Genres</h4>
        {manga.genres.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-2">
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

export function MangaSearch() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MangaSearchResult[]>([]);
  const [selectedManga, setSelectedManga] =
    useState<MangaSearchResult | null>(null);
  const [searchStatus, setSearchStatus] = useState<SearchStatus>("idle");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [isAdded, setIsAdded] = useState(false);
  const [isAlreadyInLibrary, setIsAlreadyInLibrary] = useState(false);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [isRefreshing, startTransition] = useTransition();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const detailsHeadingRef = useRef<HTMLHeadingElement>(null);

  const closeSearch = useCallback(() => {
    if (isAdding) {
      return;
    }

    setIsOpen(false);
    setSelectedManga(null);
    setQuery("");
    setResults([]);
    setSearchStatus("idle");
    setSearchError(null);
    setAddError(null);
    setIsAdded(false);
    setIsAlreadyInLibrary(false);
    triggerRef.current?.focus();
  }, [isAdding]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const trimmedQuery = query.trim();

    if (trimmedQuery.length < 2) {
      return;
    }

    const controller = new AbortController();
    let isCurrentRequest = true;
    let didTimeout = false;
    let requestTimeout: number | undefined;

    const debounceTimeout = window.setTimeout(async () => {
      if (!isCurrentRequest) {
        return;
      }

      setSearchStatus("loading");
      setSearchError(null);
      requestTimeout = window.setTimeout(() => {
        if (isCurrentRequest) {
          didTimeout = true;
          controller.abort();
        }
      }, SEARCH_TIMEOUT_MS);

      try {
        const response = await fetch(
          `/api/manga/search?q=${encodeURIComponent(trimmedQuery)}`,
          { signal: controller.signal },
        );
        const payload = (await response.json()) as {
          results?: MangaSearchResult[];
          error?: string;
        };

        if (!response.ok) {
          throw new Error(
            payload.error ?? "Manga search is temporarily unavailable.",
          );
        }

        if (!isCurrentRequest) {
          return;
        }

        setResults(payload.results ?? []);
        setSearchStatus("success");
      } catch (error) {
        if (!isCurrentRequest) {
          return;
        }

        if (
          !didTimeout &&
          error instanceof DOMException &&
          error.name === "AbortError"
        ) {
          return;
        }

        setResults([]);
        setSearchStatus("error");
        setSearchError(
          didTimeout
            ? SEARCH_TIMEOUT_MESSAGE
            : error instanceof Error
              ? error.message
              : "Manga search is temporarily unavailable.",
        );
      } finally {
        if (requestTimeout !== undefined) {
          window.clearTimeout(requestTimeout);
        }
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      isCurrentRequest = false;
      window.clearTimeout(debounceTimeout);
      if (requestTimeout !== undefined) {
        window.clearTimeout(requestTimeout);
      }
      controller.abort();
    };
  }, [isOpen, query, searchAttempt]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeSearch();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const dialog = dialogRef.current;
      if (!dialog) {
        return;
      }

      const focusableElements = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);

      if (focusableElements.length === 0) {
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement =
        focusableElements[focusableElements.length - 1];

      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, closeSearch]);

  useEffect(() => {
    if (selectedManga) {
      detailsHeadingRef.current?.focus();
    }
  }, [selectedManga]);

  function openSearch() {
    setIsOpen(true);
    setSelectedManga(null);
    setAddError(null);
    setIsAdded(false);
    setIsAlreadyInLibrary(false);
  }

  async function addManga() {
    if (!selectedManga) {
      return;
    }

    setIsAdding(true);
    setAddError(null);

    try {
      const response = await fetch("/api/manga/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: selectedManga.providerId,
          externalId: selectedManga.externalId,
        }),
      });
      const payload = (await response.json()) as {
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        if (response.status === 409 && payload.code === "duplicate") {
          setIsAlreadyInLibrary(true);
          setAddError(
            payload.error ?? "This manga is already in your library.",
          );
          return;
        }

        if (
          payload.code === "catalog_migration_required" ||
          payload.code === "server_configuration_required"
        ) {
          throw new Error(ADD_UNAVAILABLE_MESSAGE);
        }

        throw new Error(payload.error ?? ADD_FALLBACK_MESSAGE);
      }

      setIsAdded(true);
      startTransition(() => router.refresh());
    } catch (error) {
      setAddError(
        error instanceof Error ? error.message : ADD_FALLBACK_MESSAGE,
      );
    } finally {
      setIsAdding(false);
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openSearch}
        aria-haspopup="dialog"
        className="flex min-h-11 items-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-400/10 px-4 text-sm font-semibold text-cyan-200 transition hover:bg-cyan-400/20"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        Add manga
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 px-3 py-5 backdrop-blur-sm sm:px-6 sm:py-10"
          role="presentation"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target) {
              closeSearch();
            }
          }}
        >
          <section
            ref={dialogRef}
            aria-labelledby="manga-search-title"
            aria-modal="true"
            className="w-full max-w-3xl rounded-3xl border border-white/[0.1] bg-sidebar p-4 shadow-2xl sm:p-6"
            role="dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                  Manga catalog
                </p>
                <h2
                  id="manga-search-title"
                  className="mt-1 text-2xl font-bold text-white"
                >
                  Find a manga
                </h2>
                <p className="mt-2 text-sm text-slate-400">
                  Search MangaUpdates metadata through our catalog.
                </p>
              </div>
              <button
                type="button"
                onClick={closeSearch}
                aria-label="Close manga search"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-white/[0.05] hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {!selectedManga ? (
              <>
                <label className="mt-5 flex min-h-12 items-center gap-3 rounded-2xl border border-white/[0.1] bg-white/[0.04] px-4 text-sm text-slate-500 focus-within:border-purple-400/60">
                  <Search className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <input
                    autoFocus
                    type="search"
                    aria-label="Search manga"
                    value={query}
                    onChange={(event) => {
                      const nextQuery = event.target.value;
                      setQuery(nextQuery);
                      if (nextQuery.trim().length < 2) {
                        setResults([]);
                        setSearchError(null);
                        setSearchStatus("idle");
                      }
                    }}
                    placeholder="Search by manga title..."
                    className="w-full bg-transparent text-sm text-white outline-none placeholder:text-slate-600"
                  />
                  {searchStatus === "loading" && (
                    <LoaderCircle
                      className="h-4 w-4 shrink-0 animate-spin text-purple-300"
                      aria-hidden="true"
                    />
                  )}
                </label>

                <div className="sr-only" role="status" aria-live="polite">
                  {searchStatus === "loading"
                    ? "Searching for manga…"
                    : searchStatus === "success"
                      ? results.length === 0
                        ? `No manga matched "${query.trim()}".`
                        : `${results.length} ${results.length === 1 ? "manga" : "manga"} found.`
                      : ""}
                </div>

                <div className="mt-5">
                  {searchStatus === "idle" && (
                    <p className="py-10 text-center text-sm text-slate-500">
                      Enter at least 2 characters to search.
                    </p>
                  )}
                  {searchStatus === "error" && (
                    <div
                      role="alert"
                      className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-4 text-sm text-rose-200"
                    >
                      <p>{searchError}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setResults([]);
                          setSearchStatus("loading");
                          setSearchAttempt((attempt) => attempt + 1);
                        }}
                        className="mt-3 min-h-11 rounded-lg border border-rose-300/30 px-3 text-xs font-semibold text-rose-100 transition hover:bg-rose-300/10"
                      >
                        Try again
                      </button>
                    </div>
                  )}
                  {searchStatus === "success" && results.length === 0 && (
                    <p className="py-10 text-center text-sm text-slate-500">
                      No manga matched &ldquo;{query.trim()}&rdquo;.
                    </p>
                  )}
                  {results.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {results.map((manga, index) => (
                        <SearchResultCard
                          key={manga.externalId}
                          manga={manga}
                          index={index}
                          onSelect={() => {
                            setSelectedManga(manga);
                            setAddError(null);
                            setIsAdded(false);
                            setIsAlreadyInLibrary(false);
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="mt-5">
                <MangaDetails
                  manga={selectedManga}
                  index={results.findIndex(
                    (result) => result.externalId === selectedManga.externalId,
                  )}
                  isAdding={isAdding}
                  isAdded={isAdded}
                  isAlreadyInLibrary={isAlreadyInLibrary}
                  addError={addError}
                  headingRef={detailsHeadingRef}
                  onBack={() => {
                    setSelectedManga(null);
                    setAddError(null);
                    setIsAdded(false);
                    setIsAlreadyInLibrary(false);
                  }}
                  onAdd={addManga}
                />
              </div>
            )}
          </section>
        </div>
      )}

      {isRefreshing && (
        <span className="sr-only" role="status">
          Refreshing your manga library
        </span>
      )}
    </>
  );
}

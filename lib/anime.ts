export type AnimeSearchResult = {
  malId: number;
  title: string;
  titleEnglish: string | null;
  titleJapanese: string | null;
  coverImageUrl: string | null;
  year: number | null;
  type: string | null;
  status: string | null;
  episodes: number | null;
  synopsis: string | null;
  genres: string[];
};

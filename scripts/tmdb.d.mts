import type { GuideEpisode, Provider, ReturningStatus, Runtime, Season, ShowFormat } from "../src/lib/types";

export const IMAGE_BASE: string;

export interface TmdbSearchResult {
  genre_ids?: number[];
  id: number;
  name: string;
  original_name?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string | null;
  popularity?: number;
}

export interface TmdbClient {
  search(title: string, year?: number): Promise<TmdbSearchResult[]>;
  details(id: number, options?: { season?: number | null }): Promise<Record<string, unknown>>;
  providers(id: number): Promise<Record<string, unknown> | null>;
  season(id: number, number: number): Promise<Record<string, unknown>>;
  discover(from: string, to: string, page?: number): Promise<{ results: TmdbSearchResult[]; total_pages: number }>;
}

export function createClient(options: { key: string; region?: string; fetchImpl?: typeof fetch }): TmdbClient;
export function mapLimit<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]>;
export function toReturningStatus(tmdb: unknown): ReturningStatus;
export const HOUR_FROM: number;
export function medianRuntime(runtimes: (number | null | undefined)[], least?: number): number | null;
export interface RuntimeMeasurement {
  minutes: number;
  /** episodes = a real season sampled; listed = TMDB's own figure; last = the finale. */
  from: "episodes" | "listed" | "last";
  season?: number;
}
export function measureRuntime(tmdb: unknown, season?: unknown): RuntimeMeasurement | null;
export function seasonToSample(seasons?: Season[]): number | null;
export function applyRuntime(show: Record<string, unknown>, measured: RuntimeMeasurement | null): void;
export function toRuntime(tmdb: unknown, measured?: RuntimeMeasurement | null): Runtime;
export function toFormat(tmdb: unknown, current?: ShowFormat): ShowFormat;
export function toProviders(entry: unknown): Provider[];
export function toSeasons(tmdb: unknown, existing?: Season[], now?: number): Season[];
export function toGuide(season: unknown): GuideEpisode[];
export function matchKey(title: string): string;
export function bestMatch(title: string, results: TmdbSearchResult[]): TmdbSearchResult | null;

/** The four ballots. Which ones a show appears on is derived, never typed in. */
export type LedgerId = "weekly" | "hour" | "half" | "mini";

export type PersonId = string;

/** Runtime bucket. Anything 40 minutes or over counts as an hour show. */
export type Runtime = 30 | 60 | null;

export type ShowFormat = "series" | "mini" | "anthology" | "documentary" | "limited";

/** TMDB's status, collapsed to what actually matters when picking a show. */
export type ReturningStatus = "returning" | "ended" | "unknown";

export type WatchState = "unwatched" | "in_progress" | "complete";

export interface Season {
  number: number;
  name?: string;
  episodes: number;
  /**
   * How many of those episodes have gone out. A season still airing has fewer
   * than it will end with, and there is no being behind on one nobody has
   * seen. Missing on data written before this was tracked: assume all of them.
   */
  aired?: number;
  airDate?: string | null;
  watched: boolean;
}

export interface Provider {
  name: string;
  /** flatrate = included with a subscription; the rest cost extra. */
  type: "flatrate" | "free" | "ads" | "rent" | "buy";
  logo?: string | null;
}

export interface Show {
  id: string;
  title: string;
  runtime: Runtime;
  /**
   * Runtime chosen by hand, so the nightly refresh leaves it alone. Without
   * this the refresh would only ever fill a blank one in, and a show the
   * workbook filed on the wrong sheet would keep that runtime for ever.
   */
  runtimeByHand?: boolean;
  /** The length an episode actually runs to, which the 30/60 split is read off. */
  runtimeMinutes?: number;
  /** Where that came from: a sampled season, TMDB's own figure, or the finale. */
  runtimeFrom?: "episodes" | "listed" | "last";
  /** Which season was sampled, so the figure can be checked against it. */
  runtimeSeason?: number;
  format: ShowFormat;
  franchise: string | null;
  /** Set when the show is watched as part of a combined universe instead. */
  universe: string | null;
  /** True on the one show that carries the votes for a whole universe. */
  universeEntry?: boolean;
  /** Carried over from the workbook as started-but-unfinished, seasons unticked. */
  startedNotFinished?: boolean;
  /**
   * When a new season starts, put the show on the side list rather than back
   * on a ballot. A show set this way stays off the ballots: it is watched
   * alongside what the voting chose, never in place of it.
   */
  autoResume?: boolean;
  /**
   * The last season that brought it back. Kept so a season does that once:
   * dropping the show off the side list should stick until the next one.
   */
  resumedSeason?: number;
  /** Added as already finished; the next refresh ticks off what had aired. */
  assumeWatched?: boolean;
  status: ReturningStatus;
  /** Premiere date of the next season, when one is scheduled. */
  nextAirDate?: string | null;
  tmdbId: number | null;
  poster?: string | null;
  providers: Provider[];
  providersUpdated?: string | null;
  seasons: Season[];
  votes: Record<LedgerId, Record<PersonId, number>>;
  /** Set by hand when a show should never appear on a given ballot. */
  exclude?: LedgerId[];
  addedAt?: string;
  notes?: string;
}

/** One completed draw. Everything needed to re-verify the result later. */
export interface Draw {
  id: string;
  ledger: LedgerId;
  drawnAt: string;
  /** Each person's full allocation at the moment of the draw. */
  allocations: Record<PersonId, Record<string, number>>;
  totalWeight: number;
  /** The winning ticket, in [1, totalWeight]. */
  roll: number;
  seed: string;
  winnerId: string;
  winnerTitle: string;
  /** The season(s) the winner was on the ballot for. */
  ballot?: string;
  /** Every show that had points, richest first, for the near-miss history. */
  standings: { id: string; title: string; weight: number }[];
}

/** A show TMDB suggested that nobody has ruled on yet. */
export interface InboxItem {
  tmdbId: number;
  title: string;
  firstAirDate?: string | null;
  overview?: string;
  poster?: string | null;
  network?: string | null;
  runtime: Runtime;
  suggestedAt: string;
}

export interface UniverseItem {
  /** "Arrow S01E01 Pilot", "Iron Man", "Loki S01" — as written in the order. */
  label: string;
  watched: boolean;
}

export interface Universe {
  id: string;
  name: string;
  /** The show row that holds this universe's points on the ballots. */
  entryShowId: string;
  order: UniverseItem[];
}

/** One episode as the guide holds it: what it is called, and when it went out. */
export interface GuideEpisode {
  /** Episode number within its season. */
  n: number;
  /** Null where TMDB has no title worth showing. */
  title: string | null;
  /** Null where TMDB has no date, which counts as not out yet. */
  airDate: string | null;
}

/**
 * Episode titles and air dates, for the handful of shows being watched.
 *
 * Kept out of shows.json and fetched only for what is being tracked: a
 * thousand shows' episodes would be megabytes, and the titles are only of use
 * where you are actually working through a run. Air dates are also what says
 * which episodes exist to be watched at all.
 */
export interface EpisodeGuide {
  updatedAt: string | null;
  /** Show id -> season number -> that season's episodes, in order. */
  shows: Record<string, Record<number, GuideEpisode[]>>;
}

/**
 * Which seasons of a show are sitting on the Plex server, keyed by show id.
 * Kept in its own file: it is regenerated wholesale by the sync script and has
 * nothing to do with how anyone voted.
 */
export interface PlexLibrary {
  updatedAt: string | null;
  /** Show id -> the season numbers present. An empty list means none. */
  shows: Record<string, number[]>;
}

/** How far into the current pick you are, and what the schedule expects. */
export interface Progress {
  /** Which show this is about; progress resets when the pick changes. */
  showId: string;
  /** Episodes watched, counted from the first episode of the first season. */
  episode: number;
  /** The night the run began. Left out until someone sets it. */
  startedOn?: string;
  /** Where the run began, so a show picked up mid-way paces correctly. */
  startEpisode: number;
  /** Weekends that were worth a double sitting. */
  longWeekends: number;
  /**
   * The seasons this run covers — what the vote actually bought, which is not
   * the same as what is next. Finishing them ends the run and asks whether to
   * vote again or carry on, rather than quietly rolling onto the next half.
   */
  seasons?: number[];
}

/**
 * What a cursor belongs to: one of the four ballots, or a show on the side.
 *
 * Side shows have no ballot and never draw, but they are watched the same way
 * — an episode at a time — so they keep a cursor of their own.
 */
export type RunId = LedgerId | `aside:${string}`;

/** What is being watched right now, and what is queued outside the voting. */
export interface Watching {
  /** The show each ballot is on. Set by keeping a draw, or chosen by hand. */
  picks: Partial<Record<LedgerId, string | null>>;
  /** Shows being watched outside the voting framework, in the order added. */
  asides: string[];
  /** Episode-level progress, by ballot and by show on the side. */
  progress?: Partial<Record<RunId, Progress>>;
}

export interface Dataset {
  people: PersonId[];
  displayNames?: Record<PersonId, string>;
  shows: Show[];
  universes: Universe[];
  history: Draw[];
  inbox: InboxItem[];
  /** TMDB ids turned down, so nothing suggests them again. */
  dismissed: number[];
  plex: PlexLibrary;
  guide: EpisodeGuide;
  watching: Watching;
  updatedAt?: string;
}

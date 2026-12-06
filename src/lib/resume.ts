import { airedIn, today } from "./episodes";
import type { Dataset, Show } from "./types";

/**
 * Shows that come back on their own.
 *
 * A show marked this way never goes back on a ballot: when a new season
 * starts it joins the side list, to be watched alongside whatever the votes
 * landed on. It must not take a ballot's place — the whole point is that it
 * does not displace something the two of you chose.
 */
export interface Resumption {
  show: Show;
  /** The season whose arrival brings it back. */
  season: number;
}

/**
 * What the side list should pick up, given what has aired.
 *
 * Once per season, and only once it is actually airing: a season TMDB has
 * listed for next autumn is not a reason to put anything anywhere. Dropping a
 * show off the side list is final until the season after, which is why the
 * season that brought it back is remembered rather than inferred from the
 * list it is on.
 */
export function toResume(data: Dataset, stamp = today()): Resumption[] {
  const onTheSide = new Set(data.watching.asides);

  return data.shows.flatMap((show) => {
    if (!show.autoResume || onTheSide.has(show.id)) return [];

    // The latest season that has started, not the earliest: with two of them
    // out at once it comes back for the newer, and the older is in front of
    // you anyway. Anything at or below the season that last brought it back
    // has had its turn.
    const started = show.seasons
      .filter((season) => !season.watched && airedIn(show, season, data.guide, stamp) > 0)
      .map((season) => season.number)
      .filter((number) => number > (show.resumedSeason ?? 0));

    return started.length ? [{ show, season: Math.max(...started) }] : [];
  });
}

/** Where a show set to come back on its own currently stands. */
export function describeResume(show: Show, data: Dataset, stamp = today()): string {
  if (data.watching.asides.includes(show.id)) {
    return show.resumedSeason ? `season ${show.resumedSeason}, on the side list` : "on the side list";
  }
  const waiting = show.seasons.find((season) => !season.watched);
  if (!waiting) return "nothing new yet";
  if (airedIn(show, waiting, data.guide, stamp) === 0) return `waiting for season ${waiting.number}`;
  // Out, not on the list, and already counted: taken off by hand, and it
  // stays off until the season after.
  return waiting.number <= (show.resumedSeason ?? 0)
    ? `season ${waiting.number} is out — you took it off the side list`
    : `season ${waiting.number} is out`;
}

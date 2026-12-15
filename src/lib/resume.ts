import { airedEpisodes, airedIn, cursorIn, nextAiring, shortDate, today, totalEpisodes } from "./episodes";
import { asideRun } from "./ledgers";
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

/**
 * Nothing left of it to watch, and nothing booked in.
 *
 * A show on the side list in this state is not being watched, it is being
 * waited for, and it belongs with the others that are waiting rather than at
 * the top of a list of things to get on with. One with a date is still in
 * flight — "caught up, next Tuesday" is a show you are in the middle of.
 */
export function waitingForMore(show: Show, data: Dataset, stamp = today()): boolean {
  const watched = cursorIn(show, data.watching.progress?.[asideRun(show.id)]);
  if (airedEpisodes(show, data.guide, stamp) > watched) return false;
  // A show that has ended and been watched to the end waits for nothing. It
  // stays on the side list, where the button for clearing finished shows can
  // see it; filing it under things that come back would be a small lie.
  if (show.status === "ended" && totalEpisodes(show) <= airedEpisodes(show, data.guide, stamp)) return false;
  return !scheduled(show, data, stamp);
}

/** The side list in two parts: what you are watching, and what you await. */
export function splitAsides(data: Dataset, stamp = today()): { watching: Show[]; waiting: Show[] } {
  const shows = data.watching.asides
    .map((id) => data.shows.find((show) => show.id === id))
    .filter((show): show is Show => show !== undefined);

  return {
    watching: shows.filter((show) => !waitingForMore(show, data, stamp)),
    waiting: shows.filter((show) => waitingForMore(show, data, stamp)),
  };
}

/** The next episode's date, where one is known and still to come. */
function scheduled(show: Show, data: Dataset, stamp: string): string | null {
  const dated = nextAiring(show, data.guide, stamp)?.airDate;
  if (dated) return dated;
  // The show's own field is a fallback for anything the guide has not reached.
  return show.nextAirDate && show.nextAirDate > stamp ? show.nextAirDate : null;
}

/** Where a show that is waiting to come back currently stands. */
export function describeWaiting(show: Show, data: Dataset, stamp = today()): string {
  const next = show.seasons.find((season) => !season.watched);

  // Out already, and not on the side list: taken off by hand, and it stays
  // off until the season after.
  if (next && !data.watching.asides.includes(show.id) && airedIn(show, next, data.guide, stamp) > 0) {
    return next.number <= (show.resumedSeason ?? 0)
      ? `season ${next.number} is out — you took it off the side list`
      : `season ${next.number} is out`;
  }

  const date = scheduled(show, data, stamp);
  if (date) return `season ${next?.number ?? ""} from ${shortDate(date, stamp)}`.replace("  ", " ");
  return next ? `waiting for season ${next.number}` : "nothing scheduled yet";
}

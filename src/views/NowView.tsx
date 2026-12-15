import { useEffect, useMemo, useState } from "react";
import {
  airedEpisodes,
  airedIn,
  airsNext,
  episodesFromSeasons,
  episodesLeftIn,
  formatPosition,
  fullyAired,
  perSitting,
  positionAfter,
} from "../lib/episodes";
import {
  LEDGERS,
  asideRun,
  ballotFor,
  caughtUp,
  labelForSeasons,
  runFinished,
  runSeasons,
  unwatchedSeasons,
} from "../lib/ledgers";
import type { Store } from "../lib/store";
import type { Dataset, LedgerId, Show } from "../lib/types";
import { describeWaiting, splitAsides, toResume } from "../lib/resume";
import { EpisodeTracker } from "./EpisodeTracker";
import { Poster, ProviderTags, StatusPill } from "./ShowBits";

/**
 * What a ballot is currently on: whatever was chosen by hand, otherwise the
 * last draw it kept. An explicit null means the ballot was cleared on purpose.
 */
function pickFor(data: Dataset, ledger: LedgerId): Show | null {
  const chosen = data.watching.picks[ledger];
  if (chosen === null) return null;
  if (chosen) return data.shows.find((s) => s.id === chosen) ?? null;

  for (let i = data.history.length - 1; i >= 0; i--) {
    const draw = data.history[i];
    if (draw.ledger !== ledger) continue;
    const show = data.shows.find((s) => s.id === draw.winnerId);
    if (!show) continue;
    return caughtUp(show) ? null : show;
  }
  return null;
}

export function NowView({
  store,
  data,
  onVote,
}: {
  store: Store;
  data: Dataset;
  /** Send the ballot page to a ledger, for when a run has had its turn. */
  onVote: (ledger: LedgerId) => void;
}) {
  /**
   * Shows that bring themselves back: the moment a new season is out, onto
   * the side list, rather than waiting to be noticed or taking a ballot's
   * place. The season is written down with it, so dropping the show off that
   * list holds until the season after.
   */
  const resuming = useMemo(() => toResume(data), [data]);
  const { dispatch } = store;
  useEffect(() => {
    if (resuming.length === 0) return;
    dispatch(
      ...resuming.flatMap(({ show, season }) => [
        { type: "aside" as const, showId: show.id, add: true },
        { type: "field" as const, showId: show.id, patch: { resumedSeason: season } },
      ]),
    );
  }, [resuming, dispatch]);

  /**
   * Everything waiting for a new season, in one place: shows set to come
   * back on their own, and shows on the side list you are level with that
   * have nothing booked in. The second kind is the same thing by another
   * route — you are keeping an eye on it, there is just nothing to watch —
   * and leaving them at the top of the side list buries what is.
   */
  const { watching: onTheSide, waiting } = useMemo(() => splitAsides(data), [data]);
  const comingBack = useMemo(() => {
    // Armed shows that are on the side list are either being watched, in
    // which case the side list is where to look for them, or parked, in
    // which case the first half of this already has them.
    const onSide = new Set(data.watching.asides);
    return [...waiting, ...data.shows.filter((show) => show.autoResume && !onSide.has(show.id))];
  }, [data.shows, data.watching.asides, waiting]);

  return (
    <div className="now">
      <div className="now-main">
        {LEDGERS.map((ledger) => (
          <PickCard key={ledger.id} store={store} data={data} ledger={ledger.id} onVote={onVote} />
        ))}

        {comingBack.length > 0 && (
          <div className="panel">
            <strong>Comes back on its own</strong>
            <p className="small muted">
              Nothing to watch of these today. When a new season starts they go on the side list,
              never to a ballot — nothing you voted for loses its place.
            </p>
            {comingBack.map((show) => (
              <div key={show.id} className="row" style={{ justifyContent: "space-between", padding: "6px 0" }}>
                <span className="stack">
                  <strong className="small">{show.title}</strong>
                  <span className="small muted">{describeWaiting(show, data)}</span>
                </span>
                <span className="row small">
                  <ProviderTags show={show} limit={2} />
                  {data.watching.asides.includes(show.id) && (
                    <button
                      className="small"
                      title="Take it off the side list"
                      onClick={() => store.dispatch({ type: "aside", showId: show.id, add: false })}
                    >
                      Remove
                    </button>
                  )}
                  {show.autoResume && (
                    <button
                      className="small"
                      title="Stop bringing this one back"
                      onClick={() =>
                        store.dispatch({ type: "field", showId: show.id, patch: { autoResume: false } })
                      }
                    >
                      Stop
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <AsidePanel store={store} data={data} shows={onTheSide} waiting={waiting.length} />
    </div>
  );
}

function PickCard({
  store,
  data,
  ledger,
  onVote,
}: {
  store: Store;
  data: Dataset;
  ledger: LedgerId;
  onVote: (ledger: LedgerId) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const show = pickFor(data, ledger);
  const ledgerName = LEDGERS.find((l) => l.id === ledger)!.name;

  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="small muted">{ledgerName}</span>
        <span className="row small">
          <button className="small" onClick={() => setChoosing(!choosing)}>
            {show ? "Pick something else" : "Choose a show"}
          </button>
          {show && (
            <button className="small" onClick={() => store.dispatch({ type: "setPick", ledger, showId: null })}>
              Clear
            </button>
          )}
        </span>
      </div>

      {choosing && (
        <ShowPicker
          data={data}
          onPick={(id) => {
            store.dispatch({ type: "setPick", ledger, showId: id });
            setChoosing(false);
          }}
        />
      )}

      {show ? <PickBody store={store} data={data} ledger={ledger} show={show} onVote={onVote} /> : (
        <p className="small muted" style={{ marginBottom: 0 }}>
          Nothing on the go. Draw one, or choose it yourself.
        </p>
      )}
    </div>
  );
}

function PickBody({
  store,
  data,
  ledger,
  show,
  onVote,
}: {
  store: Store;
  data: Dataset;
  ledger: LedgerId;
  show: Show;
  onVote: (ledger: LedgerId) => void;
}) {
  const progress = data.watching.progress?.[ledger];
  // What this run covers, not what the ballot would land on next: the two part
  // company as soon as the first season of the run is ticked off.
  const run = runSeasons(show, ledger, progress);
  const finished = caughtUp(show) || runFinished(show, run);
  // Counted from the episode cursor, so moving it moves this figure too — part
  // way through a season, whole unwatched seasons overstate what is left.
  const cursor = progress?.showId === show.id ? progress.episode : episodesFromSeasons(show);
  const episodesLeft = episodesLeftIn(show, run, cursor);
  const weeksLeft = Math.ceil(episodesLeft / perSitting(show));
  const universe = data.universes.find((u) => u.id === show.universe);
  const nextUp = universe?.order.find((i) => !i.watched);

  return (
    <>
      <div className="row" style={{ alignItems: "flex-start", marginTop: 8 }}>
        <Poster show={show} size={64} />
        <div className="stack" style={{ flex: "1 1 220px" }}>
          <strong style={{ fontSize: 19 }}>{show.title}</strong>
          <span className="small">{nextUp ? `Up next: ${nextUp.label}` : labelForSeasons(show, run)}</span>
          <span className="row small" style={{ gap: 6 }}>
            <StatusPill show={show} />
            <ProviderTags show={show} limit={3} />
            {(data.plex.shows[show.id] ?? []).length > 0 && <span className="pill flat">On Plex</span>}
          </span>
        </div>
        {episodesLeft > 0 && (
          <div className="stack" style={{ alignItems: "flex-end" }}>
            <strong style={{ fontSize: 22 }}>{episodesLeft}</strong>
            <span className="small muted">
              episode{episodesLeft === 1 ? "" : "s"} to go
              {ledger === "weekly" && ` · ${weeksLeft} more Friday${weeksLeft === 1 ? "" : "s"}`}
            </span>
          </div>
        )}
      </div>

      {finished && <HadItsTurn store={store} ledger={ledger} show={show} onVote={onVote} />}

      <EpisodeTracker
        store={store}
        run={ledger}
        ledger={ledger}
        show={show}
        stored={progress}
        guide={data.guide}
      />

      {!nextUp && show.seasons.length === 0 && (
        <p className="small muted" style={{ marginBottom: 0 }}>
          No season list yet — the nightly refresh fills these in from TMDB.
        </p>
      )}

      {show.status === "returning" && (
        <label className="row small muted" style={{ marginTop: 10, gap: 8 }}>
          <input
            type="checkbox"
            checked={show.autoResume === true}
            onChange={(e) =>
              store.dispatch({ type: "field", showId: show.id, patch: { autoResume: e.target.checked } })
            }
          />
          <span>When a new season starts, put it on the side list rather than to a vote.</span>
        </label>
      )}
    </>
  );
}

/**
 * The run is over: vote again, or carry on by hand.
 *
 * A vote buys a season, or half a long series — not the whole thing — so when
 * that much is watched the ballot has had its turn. Rolling straight on to the
 * next half would skip the vote that decides whether it is next at all.
 */
function HadItsTurn({
  store,
  ledger,
  show,
  onVote,
}: {
  store: Store;
  ledger: LedgerId;
  show: Show;
  onVote: (ledger: LedgerId) => void;
}) {
  const next = ballotFor(show, ledger);

  return (
    <div className="turn-over">
      <strong className="small">
        {next.seasons.length > 0 ? `${show.title} has had its turn.` : `${show.title} is finished.`}
      </strong>
      <p className="small muted" style={{ margin: "4px 0 8px" }}>
        {next.seasons.length > 0
          ? `Put it back to a vote, or carry on with ${next.label.toLowerCase()} without voting.`
          : "Nothing left to watch — the ballot is free for something else."}
      </p>
      <div className="row small">
        <button className="primary small" onClick={() => onVote(ledger)}>
          Vote now
        </button>
        {next.seasons.length > 0 && (
          <button
            className="small"
            onClick={() =>
              store.dispatch({ type: "continueRun", ledger, showId: show.id, seasons: next.seasons })
            }
          >
            Keep going — {next.label}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Where a show stands, in a few words. A show with no season list yet is not
 * finished — TMDB simply has not filled it in.
 */
function describeProgress(show: Show): string {
  if (show.seasons.length === 0) return "seasons not known yet";
  const left = unwatchedSeasons(show).length;
  if (left > 0) return `${left} season${left === 1 ? "" : "s"} left`;
  // Level with it is not the same as done with it.
  return show.status === "returning" ? "caught up — more to come" : "finished";
}

/** Search the whole list to put a ballot, or the side list, on something. */
function ShowPicker({
  data,
  onPick,
  caughtUpToo = false,
}: {
  data: Dataset;
  onPick: (id: string) => void;
  /**
   * Offer shows with nothing left to watch as well. A ballot has no use for
   * one, but the side list is exactly where a show you are level with
   * belongs: that is what following it between seasons looks like.
   */
  caughtUpToo?: boolean;
}) {
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) return [];
    return data.shows
      .filter((show) => caughtUpToo || !caughtUp(show))
      .filter((show) => show.title.toLowerCase().includes(needle))
      .slice(0, 12);
  }, [data.shows, query, caughtUpToo]);

  return (
    <div className="stack" style={{ marginTop: 10 }}>
      <input autoFocus placeholder="Search every show…" value={query} onChange={(e) => setQuery(e.target.value)} />
      {matches.map((show) => (
        <button key={show.id} className="small" style={{ textAlign: "left" }} onClick={() => onPick(show.id)}>
          {show.title}
          <span className="muted"> · {describeProgress(show)}</span>
        </button>
      ))}
      {query.trim().length >= 2 && matches.length === 0 && (
        <span className="small muted">Nothing matches.</span>
      )}
    </div>
  );
}

/**
 * One show on the side, with its episodes and seasons a click away.
 *
 * Nothing here goes through a ballot, so this is the only place these can be
 * ticked off — collapsed by default, because the panel is narrow and a
 * long-running show would otherwise fill it. Most of these are still going
 * out week to week, so the line that matters is how many are waiting.
 */
function AsideRow({ store, data, show }: { store: Store; data: Dataset; show: Show }) {
  const [open, setOpen] = useState(false);
  const run = asideRun(show.id);
  const progress = data.watching.progress?.[run];
  const cursor = progress?.showId === show.id ? progress.episode : episodesFromSeasons(show);
  const waiting = Math.max(0, airedEpisodes(show, data.guide) - cursor);
  const upNext = positionAfter(show.seasons, cursor);

  return (
    <div className="aside-row-wrap">
      <div className="row aside-row">
        <button
          className="stack aside-open"
          onClick={() => setOpen(!open)}
          disabled={show.seasons.length === 0}
          title={show.seasons.length ? "Show the episodes" : undefined}
        >
          <span className="small aside-title">{show.title}</span>
          <span className="small muted">
            {show.seasons.length === 0
              ? describeProgress(show)
              : waiting > 0
                ? `${formatPosition(upNext)} · ${waiting} waiting`
                : `caught up · ${airsNext(show, data.guide)}`}
          </span>
        </button>
        <button
          className="small"
          title="Remove"
          onClick={() => store.dispatch({ type: "aside", showId: show.id, add: false })}
        >
          ×
        </button>
      </div>

      {open && show.seasons.length > 0 && (
        <>
          <EpisodeTracker store={store} run={run} show={show} stored={progress} guide={data.guide} />
          <div className="seasons" style={{ paddingBottom: 6 }}>
            {show.seasons.map((season) => {
              const out = airedIn(show, season, data.guide);
              return (
                <button
                  key={season.number}
                  className={`season${season.watched ? " watched" : ""}`}
                  // Half a season is not a season: those go through the + above.
                  disabled={!season.watched && !fullyAired(show, season, data.guide)}
                  title={out < season.episodes ? `${out} of ${season.episodes} out so far` : undefined}
                  onClick={() =>
                    store.dispatch({
                      type: "season",
                      showId: show.id,
                      season: season.number,
                      watched: !season.watched,
                    })
                  }
                >
                  <span>{season.watched ? "✓" : "○"}</span>
                  <span>S{season.number}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/** Things being watched outside the voting: no ballot, no draw, just a list. */
function AsidePanel({
  store,
  data,
  shows,
  waiting,
}: {
  store: Store;
  data: Dataset;
  /** The side list, less whatever is only waiting for a new season. */
  shows: Show[];
  /** How many are waiting, so adding one and not seeing it is not a mystery. */
  waiting: number;
}) {
  const [adding, setAdding] = useState(false);
  // Only the ones with nothing more coming. A returning show you are level
  // with is the reason this list exists, and sweeping those out by accident
  // is how a show quietly stops being followed.
  const done = shows.filter((show) => caughtUp(show) && show.status === "ended");

  return (
    <aside className="now-side panel">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong className="small">On the side</strong>
        <button className="small" onClick={() => setAdding(!adding)}>
          {adding ? "Done" : "Add"}
        </button>
      </div>
      <p className="small muted">
        Watched outside the voting.
        {waiting > 0 && ` ${waiting} more ${waiting === 1 ? "is" : "are"} waiting for a new season.`}
      </p>

      {done.length > 0 && (
        <button
          className="small"
          title={`Take off: ${done.map((show) => show.title).join(", ")}`}
          onClick={() =>
            store.dispatch(...done.map((show) => ({ type: "aside" as const, showId: show.id, add: false })))
          }
        >
          Clear {done.length} finished
        </button>
      )}

      {adding && (
        <ShowPicker
          data={data}
          caughtUpToo
          onPick={(id) => {
            store.dispatch({ type: "aside", showId: id, add: true });
            setAdding(false);
          }}
        />
      )}

      <div className="stack now-side-list">
        {shows.length === 0 && !adding && <span className="small muted">Nothing here yet.</span>}
        {shows.map((show) => (
          <AsideRow key={show.id} store={store} data={data} show={show} />
        ))}
      </div>
    </aside>
  );
}

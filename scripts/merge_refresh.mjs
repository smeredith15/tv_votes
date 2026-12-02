/**
 * Three-way merge of the ledger files, for when the branch moves under a
 * running refresh.
 *
 * The app writes votes and watched-season ticks to the same files this job
 * rewrites, at whatever hour someone is on the sofa. If a vote lands while the
 * job is talking to TMDB, the push is rejected — and a blind retry would throw
 * away either the vote or an hour of metadata. So: take the branch as it now
 * stands, and lay back over it only the fields this job owns.
 *
 *   node scripts/merge_refresh.mjs <base-dir> <ours-dir>
 *
 * base-dir  the files as checked out, before this job touched them
 * ours-dir  the files as this job left them
 * The merge is written into ./data, which must already hold the branch's
 * current contents.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Fields only the refresh job ever sets, so ours always wins. */
const METADATA = [
  "status",
  "nextAirDate",
  "providers",
  "providersUpdated",
  // What an episode was measured at, and off which season: the reading behind
  // the runtime, which the app shows but never writes.
  "runtimeMinutes",
  "runtimeFrom",
  "runtimeSeason",
];

/** Fields the refresh only fills in when empty, so a human's answer wins. */
const FILL_IF_EMPTY = ["tmdbId", "poster"];

const read = (dir, name) => JSON.parse(readFileSync(join(dir, name), "utf8"));

/** The guide is newer than some checkouts, so its absence is not an error. */
const readGuide = (dir) => {
  try {
    return read(dir, "episodes.json");
  } catch {
    return { updatedAt: null, shows: {} };
  }
};
const write = (name, value) => writeFileSync(join("data", name), `${JSON.stringify(value, null, 1)}\n`);

/** Season list comes from TMDB; which of them you have watched does not. */
function mergeSeasons(ourSeasons = [], theirSeasons = []) {
  const watched = new Map(theirSeasons.map((s) => [s.number, s.watched]));
  return ourSeasons.map((season) => ({ ...season, watched: watched.get(season.number) ?? season.watched }));
}

export function mergeShows(base, ours, theirs) {
  const ourShows = new Map(ours.shows.map((s) => [s.id, s]));
  const baseIds = new Set(base.shows.map((s) => s.id));

  // Start from the branch: it holds the votes, and any show added or dropped
  // from the inbox while this job was running.
  const shows = theirs.shows.map((their) => {
    const our = ourShows.get(their.id);
    if (!our) return their;

    const merged = { ...their };
    for (const field of METADATA) {
      if (our[field] !== undefined) merged[field] = our[field];
    }
    for (const field of FILL_IF_EMPTY) {
      if (merged[field] === null || merged[field] === undefined) merged[field] = our[field];
    }
    // Runtime comes from TMDB as well, unless the branch pinned it by hand.
    if (!their.runtimeByHand && our.runtime != null) merged.runtime = our.runtime;
    if (our.seasons?.length) merged.seasons = mergeSeasons(our.seasons, their.seasons);
    return merged;
  });

  // A show this job added (never in the base, not on the branch) still belongs.
  const theirIds = new Set(theirs.shows.map((s) => s.id));
  for (const our of ours.shows) {
    if (!theirIds.has(our.id) && !baseIds.has(our.id)) shows.push(our);
  }

  return { ...theirs, shows };
}

/** Older files were a bare array; newer ones carry the refusals alongside. */
function inboxParts(value) {
  return Array.isArray(value)
    ? { pending: value, dismissed: [] }
    : { pending: value.pending ?? [], dismissed: value.dismissed ?? [] };
}

export function mergeInbox(baseRaw, oursRaw, theirsRaw) {
  const base = inboxParts(baseRaw);
  const ours = inboxParts(oursRaw);
  const theirs = inboxParts(theirsRaw);

  const baseIds = new Set(base.pending.map((i) => i.tmdbId));
  const theirIds = new Set(theirs.pending.map((i) => i.tmdbId));
  const dismissed = new Set([...theirs.dismissed, ...ours.dismissed]);

  // Only suggestions this run turned up, and only ones not since turned down.
  const fresh = ours.pending.filter(
    (i) => !baseIds.has(i.tmdbId) && !theirIds.has(i.tmdbId) && !dismissed.has(i.tmdbId),
  );
  return { pending: [...theirs.pending, ...fresh], dismissed: [...dismissed] };
}

/**
 * The episode guide, which both this job and the app can write.
 *
 * Seasons are whole units straight from TMDB, so there is no reconciling to
 * do inside one: take the branch's, and lay this run's over the top. A show
 * the run dropped as no longer watched stays until a run that is not merging
 * prunes it, which is better than losing one somebody has just picked up.
 */
export function mergeGuide(ours, theirs) {
  const shows = { ...(theirs.shows ?? {}) };
  for (const [id, seasons] of Object.entries(ours.shows ?? {})) {
    shows[id] = { ...shows[id], ...seasons };
  }
  return { updatedAt: ours.updatedAt ?? theirs.updatedAt ?? null, shows };
}

function main() {
  const [baseDir, oursDir] = process.argv.slice(2);
  if (!baseDir || !oursDir) throw new Error("Usage: merge_refresh.mjs <base-dir> <ours-dir>");

  const shows = mergeShows(read(baseDir, "shows.json"), read(oursDir, "shows.json"), read("data", "shows.json"));
  const inbox = mergeInbox(read(baseDir, "inbox.json"), read(oursDir, "inbox.json"), read("data", "inbox.json"));
  const guide = mergeGuide(readGuide(oursDir), readGuide("data"));

  write("shows.json", shows);
  write("inbox.json", inbox);
  write("episodes.json", guide);
  console.log(`Merged onto the branch: ${shows.shows.length} shows, ${inbox.length} in the inbox.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();

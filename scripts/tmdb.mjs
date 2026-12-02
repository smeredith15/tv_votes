/**
 * TMDB client, shared by the browser app and the nightly refresh job.
 *
 * Written as plain ESM so the GitHub Action can run it with bare node while
 * Vite still bundles it into the app.
 */
const BASE = "https://api.themoviedb.org/3";
export const IMAGE_BASE = "https://image.tmdb.org/t/p/w185";

/** TMDB allows bursts, but a small queue keeps a 1,000-show refresh polite. */
export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

export function createClient({ key, region = "US", fetchImpl = fetch }) {
  if (!key) throw new Error("A TMDB API key is required.");

  async function get(path, params = {}) {
    const url = new URL(BASE + path);
    url.searchParams.set("api_key", key);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(url);
      // 429 carries a Retry-After; anything else is a real failure.
      if (res.status === 429 && attempt < 4) {
        const wait = Number(res.headers.get("retry-after") ?? 1) * 1000;
        await new Promise((r) => setTimeout(r, wait));
        continue;
      }
      if (!res.ok) throw new Error(`TMDB ${res.status} on ${path}`);
      return res.json();
    }
  }

  return {
    search: (title, year) =>
      get("/search/tv", { query: title, first_air_date_year: year }).then((r) => r.results ?? []),
    /**
     * The show, and with it one season in full — appended to the same request,
     * so the episode lengths that decide half-hour from hour-long cost nothing.
     */
    details: (id, { season } = {}) =>
      get(`/tv/${id}`, {
        append_to_response: season ? `external_ids,season/${season}` : "external_ids",
      }),
    providers: (id) => get(`/tv/${id}/watch/providers`).then((r) => r.results?.[region] ?? null),
    /** One season in full: the only call that carries episode titles and dates. */
    season: (id, number) => get(`/tv/${id}/season/${number}`),
    /** Shows that premiered in a window, narrowed to first seasons. */
    discover: (from, to, page = 1, options = {}) =>
      get("/discover/tv", {
        "first_air_date.gte": from,
        "first_air_date.lte": to,
        sort_by: "popularity.desc",
        watch_region: region,
        include_adult: false,
        ...options,
        page,
      }),
  };
}

/** TMDB's seven statuses collapse to the only question that matters: more coming? */
export function toReturningStatus(tmdb) {
  switch (tmdb?.status) {
    case "Returning Series":
    case "In Production":
      return "returning";
    case "Ended":
    case "Canceled":
      return "ended";
    default:
      // "Planned", "Pilot", and anything unrecognised are genuinely unknown.
      return "unknown";
  }
}

/** Your split is at 40 minutes: below is a half-hour show, at or above an hour. */
export const HOUR_FROM = 40;

/**
 * The middle of a sample of episode lengths.
 *
 * The middle rather than the average, because a season's outliers all pull the
 * same way: a feature-length finale, a premiere with the credits over it, a
 * bottle episode. The Wire's last season runs 59 minutes an episode with a
 * 94-minute finale, and no average should be asked to survive that.
 */
export function medianRuntime(runtimes, least = 1) {
  const sample = (runtimes ?? []).filter((n) => typeof n === "number" && n > 0).sort((a, b) => a - b);
  if (sample.length < least) return null;
  const mid = sample.length >> 1;
  return sample.length % 2 ? sample[mid] : (sample[mid - 1] + sample[mid]) / 2;
}

/**
 * How long an episode runs, and how confident we are of it.
 *
 * TMDB stopped filling in episode_run_time — it is now empty for every show in
 * this ledger — so the old rule fell through to the last episode to air, every
 * single time. That is the series finale, which is routinely feature-length:
 * Veep's is 46 minutes against a 30-minute median, Arrested Development's 48
 * against 29. Both were filed as hour-long shows on the strength of it.
 *
 * So: the middle episode of a real season, where we have one. The season is
 * asked for alongside the show itself, which costs no extra request.
 */
export function measureRuntime(tmdb, season = sampledSeason(tmdb)) {
  // Three episodes at least: fewer than that is not a sample, and a season
  // two weeks old would be decided by its own feature-length premiere.
  const sampled = medianRuntime((season?.episodes ?? []).map((e) => e.runtime), 3);
  if (sampled) return { minutes: sampled, from: "episodes", season: season.season_number };

  // TMDB's own figure is a statement rather than a sample, so one will do.
  const listed = medianRuntime(tmdb?.episode_run_time);
  if (listed) return { minutes: listed, from: "listed" };

  // Last resort, and the one that got this wrong: better than nothing, but
  // recorded as the guess it is so a later run can improve on it.
  const last = tmdb?.last_episode_to_air?.runtime;
  return last ? { minutes: last, from: "last" } : null;
}

/** The season asked for with append_to_response, if the request carried one. */
function sampledSeason(tmdb) {
  const key = Object.keys(tmdb ?? {}).find((k) => k.startsWith("season/"));
  const season = key ? tmdb[key] : null;
  return season?.episodes?.length ? season : null;
}

/**
 * Which season to ask for alongside a show.
 *
 * The newest one with enough episodes out to take a middle from: a season two
 * weeks into its run has two lengths to its name, which is not a sample, and
 * falling back to the finale from there is how this went wrong in the first
 * place. Read off what is already stored, so it costs nothing to work out.
 */
export function seasonToSample(seasons = []) {
  for (let i = seasons.length - 1; i >= 0; i--) {
    const season = seasons[i];
    if ((season.aired ?? season.episodes) >= 3) return season.number;
  }
  return seasons.length ? seasons[seasons.length - 1].number : null;
}

/** Which half of the split a measurement falls in. */
export function toRuntime(tmdb, measured = measureRuntime(tmdb)) {
  if (!measured?.minutes) return null;
  return measured.minutes >= HOUR_FROM ? 60 : 30;
}

/**
 * Record what an episode of this show runs to, and how we know.
 *
 * A reading taken off a real season is never given up for one guessed from a
 * finale: a show part-way through a new season would otherwise lose a good
 * answer to a bad one every night until the season finished.
 *
 * A show whose runtime was set by hand still gets measured — the figure is
 * worth seeing next to the answer, and is how you would know to think again —
 * but the answer itself stays as it was set.
 */
export function applyRuntime(show, measured) {
  if (!measured) return;
  if (measured.from !== "episodes" && show.runtimeFrom === "episodes") return;

  show.runtimeMinutes = measured.minutes;
  show.runtimeFrom = measured.from;
  if (measured.season) show.runtimeSeason = measured.season;
  else delete show.runtimeSeason;

  if (!show.runtimeByHand) show.runtime = toRuntime(null, measured) ?? show.runtime;
}

export function toFormat(tmdb, current) {
  const types = (tmdb?.genres ?? []).map((g) => g.name);
  if (tmdb?.type === "Miniseries") return "mini";
  if (types.includes("Documentary")) return "documentary";
  // Anthology and one-and-done are judgement calls; never overwrite a human's.
  return current ?? "series";
}

export function toProviders(entry) {
  if (!entry) return [];
  const kinds = ["flatrate", "free", "ads", "rent", "buy"];
  const seen = new Map();
  for (const kind of kinds) {
    for (const provider of entry[kind] ?? []) {
      // A service that streams it with a subscription wins over renting it.
      if (!seen.has(provider.provider_name)) {
        seen.set(provider.provider_name, {
          name: provider.provider_name,
          type: kind,
          logo: provider.logo_path ?? null,
        });
      }
    }
  }
  return [...seen.values()];
}

/** Real seasons only — TMDB files extras and specials as season 0. */
export function toSeasons(tmdb, existing = [], now = Date.now()) {
  const watched = new Map(existing.map((s) => [s.number, s.watched]));
  const last = tmdb?.last_episode_to_air ?? null;
  return (tmdb?.seasons ?? [])
    .filter((s) => s.season_number > 0 && s.episode_count > 0)
    .map((s) => ({
      number: s.season_number,
      name: s.name,
      episodes: s.episode_count,
      aired: airedCount(s, last, now),
      airDate: s.air_date ?? null,
      watched: watched.get(s.season_number) ?? false,
    }));
}

/**
 * How many of a season's episodes have gone out.
 *
 * The last episode to air says where the show has got to: everything before
 * its season is done, everything after it has not started, and its own season
 * has got as far as that episode. A show that has aired nothing at all has no
 * such marker, so the season's own date decides.
 */
function airedCount(season, last, now) {
  if (last?.season_number === season.season_number) {
    return Math.max(0, Math.min(last.episode_number, season.episode_count));
  }
  if (last) return season.season_number < last.season_number ? season.episode_count : 0;
  return season.air_date && Date.parse(`${season.air_date}T00:00:00Z`) <= now ? season.episode_count : 0;
}

/**
 * A season's episodes, as the guide stores them.
 *
 * Titles TMDB has not been given read as "Episode 7", which is no more than
 * the number already says, so they are dropped. A date is what says whether an
 * episode is out yet, and an episode without one is treated as not out.
 */
export function toGuide(season) {
  return (season?.episodes ?? [])
    .map((episode) => ({
      n: episode.episode_number,
      title: /^episode\s+\d+$/i.test(String(episode.name ?? "").trim()) ? null : (episode.name ?? null),
      airDate: episode.air_date || null,
    }))
    .sort((a, b) => a.n - b.n);
}

/** Strip articles and punctuation so "The 100" and "100, The" compare equal. */
export function matchKey(title) {
  return String(title)
    .toLowerCase()
    .replace(/^(the|a|an)\s+/, "")
    .replace(/,\s*(the|a|an)$/, "")
    .replace(/[^a-z0-9]+/g, "");
}

/** Pick the search hit whose title actually matches; popularity breaks ties. */
export function bestMatch(title, results) {
  const key = matchKey(title);
  const exact = results.filter((r) => matchKey(r.name) === key || matchKey(r.original_name) === key);
  const pool = exact.length ? exact : [];
  if (pool.length === 0) return null;
  return pool.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))[0];
}

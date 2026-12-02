import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyRuntime,
  bestMatch,
  matchKey,
  measureRuntime,
  medianRuntime,
  seasonToSample,
  toProviders,
  toReturningStatus,
  toRuntime,
  toSeasons,
} from "../scripts/tmdb.mjs";

test("TMDB statuses collapse to returning, ended, or unknown", () => {
  assert.equal(toReturningStatus({ status: "Returning Series" }), "returning");
  assert.equal(toReturningStatus({ status: "In Production" }), "returning");
  assert.equal(toReturningStatus({ status: "Ended" }), "ended");
  assert.equal(toReturningStatus({ status: "Canceled" }), "ended");
  assert.equal(toReturningStatus({ status: "Planned" }), "unknown");
  assert.equal(toReturningStatus({}), "unknown");
  assert.equal(toReturningStatus(null), "unknown");
});

test("the runtime split sits at 40 minutes", () => {
  assert.equal(toRuntime({ episode_run_time: [22] }), 30);
  assert.equal(toRuntime({ episode_run_time: [39] }), 30);
  assert.equal(toRuntime({ episode_run_time: [40] }), 60);
  assert.equal(toRuntime({ episode_run_time: [58] }), 60);
  assert.equal(toRuntime({ episode_run_time: [28, 32] }), 30);
  assert.equal(toRuntime({}), null);
});

test("runtime falls back to the last aired episode", () => {
  assert.equal(toRuntime({ episode_run_time: [], last_episode_to_air: { runtime: 47 } }), 60);
});

/** A season as TMDB appends it to the show, episode lengths and all. */
const season = (number, runtimes) => ({
  season_number: number,
  episodes: runtimes.map((runtime, i) => ({ episode_number: i + 1, runtime })),
});

test("the length is taken from a real season, not from the finale", () => {
  // Veep: half-hour episodes, a 46-minute finale, and no episode_run_time at
  // all — TMDB has stopped filling that in, which is how it came to be filed
  // as an hour-long show.
  const veep = {
    episode_run_time: [],
    last_episode_to_air: { runtime: 46 },
    "season/7": season(7, [28, 29, 30, 30, 32, 32, 46]),
  };
  assert.deepEqual(measureRuntime(veep), { minutes: 30, from: "episodes", season: 7 });
  assert.equal(toRuntime(veep), 30);

  // The Wire, the other way: a 94-minute finale over 59-minute episodes.
  const wire = { episode_run_time: [], "season/5": season(5, [59, 59, 59, 59, 59, 60, 94]) };
  assert.equal(measureRuntime(wire).minutes, 59);
  assert.equal(toRuntime(wire), 60);
});

test("a sample too thin to trust gives way to what TMDB says", () => {
  // Two episodes into a new season: not a sample.
  const show = {
    episode_run_time: [22],
    last_episode_to_air: { runtime: 48 },
    "season/6": season(6, [41, 22]),
  };
  assert.deepEqual(measureRuntime(show), { minutes: 22, from: "listed" });

  // With nothing listed either, the finale is all there is — and is marked as
  // such, so a later run can better it.
  const thin = { episode_run_time: [], last_episode_to_air: { runtime: 48 }, "season/6": season(6, [41, 22]) };
  assert.deepEqual(measureRuntime(thin), { minutes: 48, from: "last" });
  assert.equal(measureRuntime({}), null);
});

test("the middle of a sample ignores what the ends do", () => {
  assert.equal(medianRuntime([30, 30, 90]), 30);
  assert.equal(medianRuntime([28, 30, 32, 34]), 31);
  // Episodes with no length recorded are not zeroes to average in.
  assert.equal(medianRuntime([null, 0, 22, 22, 22]), 22);
  assert.equal(medianRuntime([22, 22], 3), null);
  assert.equal(medianRuntime([]), null);
});

test("the season sampled is the newest with enough of it out", () => {
  const settled = [
    { number: 1, episodes: 10 },
    { number: 2, episodes: 10, aired: 10 },
  ];
  assert.equal(seasonToSample(settled), 2);

  // A season two weeks into its run sends the sample back to the last whole one.
  assert.equal(seasonToSample([...settled, { number: 3, episodes: 8, aired: 2 }]), 2);
  assert.equal(seasonToSample([]), null);
});

test("subscription services outrank renting the same show", () => {
  const providers = toProviders({
    flatrate: [{ provider_name: "Max", logo_path: "/m.jpg" }],
    rent: [{ provider_name: "Max" }, { provider_name: "Apple TV" }],
  });
  assert.deepEqual(providers, [
    { name: "Max", type: "flatrate", logo: "/m.jpg" },
    { name: "Apple TV", type: "rent", logo: null },
  ]);
});

test("a show nobody streams comes back empty rather than broken", () => {
  assert.deepEqual(toProviders(null), []);
  assert.deepEqual(toProviders({}), []);
});

test("specials are not seasons, and ticks survive a refresh", () => {
  const seasons = toSeasons(
    {
      seasons: [
        { season_number: 0, episode_count: 4, name: "Specials" },
        { season_number: 1, episode_count: 10, name: "Season 1", air_date: "2019-01-01" },
        { season_number: 2, episode_count: 8, name: "Season 2" },
        { season_number: 3, episode_count: 0, name: "Season 3" },
      ],
    },
    [{ number: 1, episodes: 10, watched: true }],
  );
  assert.deepEqual(seasons, [
    { number: 1, name: "Season 1", episodes: 10, aired: 10, airDate: "2019-01-01", watched: true },
    // No date and nothing aired to go by: taken as not out yet.
    { number: 2, name: "Season 2", episodes: 8, aired: 0, airDate: null, watched: false },
  ]);
});

test("a season still going out counts only the episodes that have aired", () => {
  const seasons = toSeasons({
    last_episode_to_air: { season_number: 3, episode_number: 5, air_date: "2026-10-21" },
    next_episode_to_air: { season_number: 3, episode_number: 6, air_date: "2026-10-28" },
    seasons: [
      { season_number: 1, episode_count: 10, air_date: "2024-01-01" },
      { season_number: 2, episode_count: 10, air_date: "2025-01-01" },
      { season_number: 3, episode_count: 12, air_date: "2026-09-16" },
      { season_number: 4, episode_count: 10, air_date: "2027-09-16" },
    ],
  });

  assert.deepEqual(
    seasons.map((s) => s.aired),
    [10, 10, 5, 0],
    "done, done, five in, not started",
  );
});

test("an episode order that outruns the season count is held to it", () => {
  // TMDB sometimes numbers a special or a two-parter past the listed count.
  const [season] = toSeasons({
    last_episode_to_air: { season_number: 1, episode_number: 13 },
    seasons: [{ season_number: 1, episode_count: 10, air_date: "2026-01-01" }],
  });
  assert.equal(season.aired, 10);
});

test("titles match across articles and punctuation", () => {
  assert.equal(matchKey("The 100"), matchKey("100, The"));
  assert.equal(matchKey("Bob's Burgers"), matchKey("Bobs Burgers"));
  assert.notEqual(matchKey("Yellowstone"), matchKey("Yellowjackets"));
});

test("a near miss is left unmatched rather than guessed at", () => {
  const results = [
    { id: 1, name: "The Office", popularity: 50 },
    { id: 2, name: "The Office Ladies", popularity: 90 },
  ];
  assert.equal(bestMatch("The Office", results).id, 1);
  assert.equal(bestMatch("Severance", results), null);
});

test("among exact title matches, the popular one wins", () => {
  const results = [
    { id: 1, name: "The Flash", popularity: 12 },
    { id: 2, name: "The Flash", popularity: 88 },
  ];
  assert.equal(bestMatch("The Flash", results).id, 2);
});

test("a runtime set by hand is measured but not overruled", () => {
  const details = { episode_run_time: [], "season/2": season(2, [43, 49, 50, 34, 32, 44, 41, 47]) };

  const pinned = { runtime: 30, runtimeByHand: true };
  applyRuntime(pinned, measureRuntime(details));
  assert.equal(pinned.runtime, 30, "their answer stands");
  assert.equal(pinned.runtimeMinutes, 43.5, "but the figure is there to argue with");

  const open = { runtime: 30 };
  applyRuntime(open, measureRuntime(details));
  assert.equal(open.runtime, 60);
});

test("a finale guess never displaces a reading off a real season", () => {
  // The Bear, mid-way through a new season: two episodes out, a 62-minute
  // finale behind it, and a 29-minute reading already on file.
  const show = { runtime: 30, runtimeMinutes: 29, runtimeFrom: "episodes", runtimeSeason: 5 };
  applyRuntime(show, measureRuntime({ last_episode_to_air: { runtime: 62 } }));

  assert.equal(show.runtime, 30);
  assert.equal(show.runtimeMinutes, 29, "the better reading stays");
});

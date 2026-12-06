import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOps, type Op } from "../src/lib/ops";
import { describeResume, toResume } from "../src/lib/resume";
import { makeData, makeShow } from "./helpers";

const TODAY = "2026-12-06";

/** Abbott: five seasons watched, a sixth listed, set to come back on its own. */
const abbott = () =>
  makeShow({
    id: "abbott",
    title: "Abbott Elementary",
    runtime: 30,
    status: "returning",
    autoResume: true,
    seasons: [
      { number: 5, episodes: 22, aired: 22, watched: true },
      { number: 6, episodes: 22, aired: 0, watched: false },
    ],
  });

/** The ops the page queues for what it finds. */
const resumeOps = (data: ReturnType<typeof makeData>): Op[] =>
  toResume(data, TODAY).flatMap(({ show, season }) => [
    { type: "aside", showId: show.id, add: true },
    { type: "field", showId: show.id, patch: { resumedSeason: season } },
  ]);

test("a season that has not started yet brings nothing back", () => {
  const data = makeData([abbott()]);
  assert.deepEqual(toResume(data, TODAY), []);
  assert.equal(describeResume(data.shows[0], data, TODAY), "waiting for season 6");
});

test("the first episode out puts the show on the side list", () => {
  const data = makeData([abbott()]);
  data.shows[0].seasons[1].aired = 1;

  const found = toResume(data, TODAY);
  assert.deepEqual(found.map((r) => [r.show.id, r.season]), [["abbott", 6]]);

  applyOps(data, resumeOps(data));
  assert.deepEqual(data.watching.asides, ["abbott"]);
  assert.equal(data.shows[0].resumedSeason, 6);
  assert.equal(describeResume(data.shows[0], data, TODAY), "season 6, on the side list");
});

test("it settles after one go rather than queueing the same change again", () => {
  const data = makeData([abbott()]);
  data.shows[0].seasons[1].aired = 3;
  applyOps(data, resumeOps(data));
  assert.deepEqual(toResume(data, TODAY), [], "nothing left to do");
});

test("dropping it off the side list holds until the next season", () => {
  const data = makeData([abbott()]);
  data.shows[0].seasons[1].aired = 22;
  applyOps(data, resumeOps(data));
  applyOps(data, [{ type: "aside", showId: "abbott", add: false }]);

  assert.deepEqual(toResume(data, TODAY), [], "season 6 has had its turn");
  assert.equal(
    describeResume(data.shows[0], data, TODAY),
    "season 6 is out — you took it off the side list",
  );

  // A seventh season starts: that is a new season, so back it comes.
  data.shows[0].seasons.push({ number: 7, episodes: 22, aired: 2, watched: false });
  assert.deepEqual(
    toResume(data, TODAY).map((r) => r.season),
    [7],
  );
});

test("a show already on the side list is left alone, and so is one not set to resume", () => {
  const data = makeData([abbott(), makeShow({ id: "sugar", seasons: [{ number: 2, episodes: 8, aired: 8, watched: false }] })]);
  data.shows[0].seasons[1].aired = 4;
  applyOps(data, [{ type: "aside", showId: "abbott", add: true }]);

  assert.deepEqual(toResume(data, TODAY), [], "on the list already, and Sugar is not set to resume");
});

test("the guide's dates answer when the season list has no counts", () => {
  const show = abbott();
  show.seasons[1] = { number: 6, episodes: 22, watched: false };
  const data = makeData([show]);
  data.guide = {
    updatedAt: null,
    shows: { abbott: { 6: [{ n: 1, title: "Volunteer Week", airDate: "2026-12-02" }] } },
  };

  assert.deepEqual(
    toResume(data, TODAY).map((r) => r.season),
    [6],
  );
  // And a date still to come is not a release.
  data.guide.shows.abbott[6] = [{ n: 1, title: "Volunteer Week", airDate: "2027-01-06" }];
  assert.deepEqual(toResume(data, TODAY), []);
});

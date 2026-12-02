import test from "node:test";
import assert from "node:assert/strict";
import {
  bingoRoomInput,
  bingoScoreCells,
  bingoSecondsRemaining,
  bingoRevealedRound,
  bingoRevealWinners,
} from "../lib/bingo.ts";

test("room creation submits only settings and playback, without any songs or playlist", () => {
  const form = new FormData();
  form.set("name", " Family ");
  form.set("type", "REGIONS");
  form.append("regionFilters", "BRAZIL");
  form.append("regionFilters", "NORTH_AMERICA");
  form.append("regionFilters", "EUROPE");
  form.append("regionFilters", "BRAZIL");
  form.set("durationSeconds", "45");
  form.set("targetPoints", "3");
  form.set("locked", "on");
  form.set("playbackMode", "SPOTIFY");
  form.set("deviceId", "dj-pc");
  form.set("playlist", "ignored");
  form.set("songs", "ignored");
  assert.deepEqual(bingoRoomInput(form), {
    name: "Family",
    regionFilters: ["BRAZIL", "NORTH_AMERICA", "EUROPE"],
    durationSeconds: 45,
    targetPoints: 3,
    locked: true,
    playbackMode: "SPOTIFY",
    deviceId: "dj-pc",
  });
  form.delete("regionFilters");
  assert.deepEqual(bingoRoomInput(form).regionFilters, []);
  form.delete("locked");
  form.delete("playbackMode");
  form.delete("deviceId");
  assert.equal(bingoRoomInput(form).locked, false);
  assert.equal(bingoRoomInput(form).playbackMode, "MANUAL");
  assert.equal(bingoRoomInput(form).deviceId, null);
});

test("each presentation cell represents one point, regardless of the bingo target", () => {
  for (const target of [1, 3, 5, 12, 100]) {
    const cells = bingoScoreCells(1, target);
    assert.equal(cells.length, target);
    assert.equal(cells.filter(Boolean).length, 1);
    assert.equal(cells[0], true);
    assert.equal(bingoScoreCells(0, target).filter(Boolean).length, 0);
    assert.equal(
      bingoScoreCells(target, target).filter(Boolean).length,
      target,
    );
  }
  assert.deepEqual(bingoScoreCells(2, 5), [true, true, false, false, false]);
});

test("projector countdown uses the round deadline and never shows negative time", () => {
  const now = Date.parse("2026-11-28T18:00:00Z");
  assert.equal(bingoSecondsRemaining("2026-11-28T18:00:27Z", now), 27);
  assert.equal(bingoSecondsRemaining("2026-11-28T18:00:00.001Z", now), 1);
  assert.equal(bingoSecondsRemaining("2026-11-28T18:00:00Z", now), 0);
  assert.equal(bingoSecondsRemaining("2026-11-28T17:59:59Z", now), 0);
  assert.equal(bingoSecondsRemaining(null, now), null);
  assert.equal(bingoSecondsRemaining("invalid", now), null);
});

test("presentation reveals songs only after reveal, including the final round", () => {
  const round = {
    id: 7,
    number: 2,
    bucket: "1970_1989",
    startedAt: null,
    endsAt: null,
    myGuess: null,
    song: {
      name: "Test song",
      artist: "Test artist",
      year: 1984,
      region: "BRAZIL",
    },
  };
  for (const phase of ["LOBBY", "PREPARED", "PLAYING"])
    assert.equal(bingoRevealedRound({ phase, round }), null);
  for (const phase of ["REVEALED", "FINISHED"])
    assert.deepEqual(bingoRevealedRound({ phase, round }), round);
  assert.equal(bingoRevealedRound({ phase: "REVEALED", round: null }), null);
  assert.equal(
    bingoRevealedRound({ phase: "REVEALED", round: { ...round, song: null } }),
    null,
  );
});

test("reveal celebrations include only this song's winners, including ties and the final song", () => {
  const players = [
    { id: "dj", name: "DJ", bingoCount: 0 },
    { id: "a", name: "Ana", bingoCount: 3 },
    { id: "b", name: "Beto", bingoCount: 1 },
    { id: "old", name: "Previous winner", bingoCount: 5 },
  ];
  const room = {
    phase: "REVEALED",
    round: { id: 7, song: { name: "Song" } },
    djPlayerId: "dj",
    winnerIds: ["a", "b", "dj", "missing"],
    players,
  };
  assert.deepEqual(
    bingoRevealWinners(room).map((p) => p.name),
    ["Ana", "Beto"],
  );
  assert.deepEqual(
    bingoRevealWinners({ ...room, phase: "FINISHED" }).map((p) => p.name),
    ["Ana", "Beto"],
  );
  assert.deepEqual(bingoRevealWinners({ ...room, winnerIds: [] }), []);
  assert.deepEqual(bingoRevealWinners({ ...room, phase: "PLAYING" }), []);
  assert.deepEqual(bingoRevealWinners({ ...room, round: null }), []);
});

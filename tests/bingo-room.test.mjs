import test from "node:test";
import assert from "node:assert/strict";
import {
  bingoRoomInput,
  bingoModeLabels,
  bucketLabels,
  bingoJoinBlock,
  bingoRefreshQueue,
  bingoScoreCells,
  bingoCountdownDeadline,
  bingoSecondsRemaining,
  bingoRevealedRound,
  bingoRevealWinners,
} from "../lib/bingo.ts";

test("the DJ can choose total scoring independently of song filters and the target", () => {
  const form = new FormData();
  form.set("targetPoints", "2");
  form.append("regionFilters", "BRAZIL");
  form.append("regionFilters", "EUROPE");
  for (const mode of ["YEARS", "TOTAL"]) {
    form.set("type", mode);
    const input = bingoRoomInput(form);
    assert.equal(input.type, mode);
    assert.equal(input.targetPoints, 2);
    assert.deepEqual(input.regionFilters, ["BRAZIL", "EUROPE"]);
  }
  assert.equal(bucketLabels.TOTAL, bingoModeLabels.TOTAL);
});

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

test("countdown follows the server deadline even when the browser clock is ahead", (t) => {
  const serverTime = "2026-11-28T18:00:00Z";
  t.mock.method(Date, "now", () => Date.parse(serverTime) + 17_000);
  const receivedAt = 1_500;
  const endsAt = "2026-11-28T18:00:30Z";
  const deadline = bingoCountdownDeadline(endsAt, serverTime, receivedAt);

  assert.equal(bingoSecondsRemaining(deadline, receivedAt), 30);
  assert.equal(bingoSecondsRemaining(deadline, receivedAt + 29_999), 1);
  assert.equal(bingoSecondsRemaining(deadline, receivedAt + 30_000), 0);
  assert.equal(bingoSecondsRemaining(deadline, receivedAt + 31_000), 0);

  // A reconnect mid-round resumes at the time left on the server.
  const resumed = bingoCountdownDeadline(endsAt, "2026-11-28T18:00:21Z", 500);
  assert.equal(bingoSecondsRemaining(resumed, 500), 9);
  assert.equal(bingoCountdownDeadline(null, serverTime, receivedAt), null);
  assert.equal(bingoCountdownDeadline("invalid", serverTime, receivedAt), null);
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

test("players can enter while the DJ prepares a song and see when to wait", () => {
  const room = { phase: "PREPARED", playerCount: 30 };
  assert.equal(bingoJoinBlock(room), null);
  assert.equal(bingoJoinBlock({ ...room, phase: "PLAYING" }), "Join after this song");
  assert.equal(bingoJoinBlock({ ...room, playerCount: 50 }), "Room full");
});

test("a slow room read completes and a burst of changes causes only one follow-up", async () => {
  const gate = Promise.withResolvers();
  let calls = 0;
  const queue = bingoRefreshQueue(async () => {
    calls++;
    if (calls === 1) await gate.promise;
  });
  const first = queue.refresh();
  for (let i = 0; i < 30; i++) void queue.refresh();
  assert.equal(calls, 1);
  gate.resolve();
  await first;
  assert.equal(calls, 2);
  queue.close();
  await queue.refresh();
  assert.equal(calls, 2);
});

test("leaving a room discards refreshes queued behind a slow request", async () => {
  const gate = Promise.withResolvers();
  let calls = 0;
  const queue = bingoRefreshQueue(async () => {
    calls++;
    await gate.promise;
  });
  const first = queue.refresh();
  void queue.refresh();
  queue.close();
  gate.resolve();
  await first;
  assert.equal(calls, 1);
});

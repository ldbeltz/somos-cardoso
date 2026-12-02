import test from "node:test";
import assert from "node:assert/strict";
import { bingoSettingsInput } from "../lib/bingo.ts";

test("room settings preserve manual duration and do not submit playback configuration", () => {
  const form = new FormData();
  form.set("name", " Family ");
  form.set("type", "REGIONS");
  form.set("durationSeconds", "0");
  form.set("targetPoints", "5");
  form.set("playbackMode", "MANUAL");
  form.set("deviceId", "changed-device");
  assert.deepEqual(bingoSettingsInput(form), {
    name: "Family",
    durationSeconds: null,
    targetPoints: 5,
  });
  form.set("durationSeconds", "45");
  assert.equal(bingoSettingsInput(form).durationSeconds, 45);
});

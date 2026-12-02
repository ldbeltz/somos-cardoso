import test from "node:test";
import assert from "node:assert/strict";
import { spotifyConnectionNotice } from "../lib/spotify.ts";
import { translate } from "../lib/translations.ts";

test("Spotify callback errors explain the failing step in both languages", () => {
  for (const code of [
    "session_missing",
    "state_invalid",
    "state_expired",
    "authorization_denied",
    "code_missing",
    "profile_403",
    "token_401",
    "token_400",
    "profile_401",
    "token_429",
    "profile_429",
  ]) {
    const notice = spotifyConnectionNotice(
      `?spotify=error&spotify_error=${code}`,
    );
    assert.equal(notice.error, true);
    assert.ok(notice.message.length > 20);
    assert.notEqual(translate("pt-BR", notice.message), notice.message);
    assert.equal(translate("en", notice.message), notice.message);
  }
});

test("callback notices ignore unknown URL text and accept legacy generic errors", () => {
  const fallback = spotifyConnectionNotice("?spotify=error");
  assert.equal(
    spotifyConnectionNotice(
      "?spotify=error&spotify_error=secret-untrusted-text",
    ).message,
    fallback.message,
  );
  assert.equal(
    spotifyConnectionNotice("?spotify=error&spotify_error=toString").message,
    fallback.message,
  );
  assert.equal(spotifyConnectionNotice("?spotify=connected").error, false);
  assert.equal(spotifyConnectionNotice("?other=value"), null);
  assert.equal(spotifyConnectionNotice("?spotify=untrusted"), null);
});

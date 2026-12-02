const failureMessages: Record<string, string> = {
  session_missing:
    "The Spotify connection session was lost. Sign in again and start a new connection from this site.",
  state_invalid:
    "The Spotify security check failed. Start a new connection in one browser tab.",
  state_expired: "Spotify authorization expired. Start a new connection.",
  authorization_denied:
    "Spotify authorization was not granted. Try connecting again and approve the requested access.",
  code_missing:
    "Spotify did not return an authorization code. Start a new connection.",
  profile_403:
    "Spotify denied access to your profile. Check that your Spotify account is allowed in the developer app and meets its Premium requirements.",
  token_401:
    "Spotify rejected the app credentials. Check the server client ID and client secret belong to the same Spotify app.",
  token_400:
    "Spotify rejected the authorization code. Check the server callback URL matches the Spotify app and start a fresh connection.",
  profile_401: "Spotify rejected the access token. Start a new connection.",
};

export function spotifyConnectionNotice(
  search: string,
): { message: string; error: boolean } | null {
  const params = new URLSearchParams(search);
  const result = params.get("spotify");
  if (result === "connected")
    return { message: "Spotify connected.", error: false };
  if (result !== "error") return null;
  const code = params.get("spotify_error") || "";
  const message =
    (Object.hasOwn(failureMessages, code)
      ? failureMessages[code]
      : undefined) ||
    (code === "token_429" || code === "profile_429"
      ? "Spotify request limit reached. Wait before trying again."
      : "Could not connect Spotify. Try again.");
  return { message, error: true };
}

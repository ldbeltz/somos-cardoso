export const bingoRegions = [
  "BRAZIL",
  "LATAM",
  "NORTH_AMERICA",
  "EUROPE",
  "ASIA_EASTERN",
] as const;

export type BingoRegion = (typeof bingoRegions)[number];
export const bingoModeLabels = {
  YEARS: "Year ranges",
  TOTAL: "Total points",
} as const;
export type BingoType = keyof typeof bingoModeLabels;
export type BingoPhase =
  | "LOBBY"
  | "PREPARED"
  | "PLAYING"
  | "REVEALED"
  | "FINISHED";

export type BingoSong = {
  name: string;
  artist: string;
  year: number;
  region: BingoRegion;
  link?: string | null;
};

export function displaySongText(value: string): string {
  if (!/[ÃÂâ]/.test(value)) return value;

  const bytes = new Uint8Array(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code > 0xff) return value;
    bytes[index] = code;
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return value;
  }
}

export type BingoSummary = {
  id: number;
  name: string;
  code: string;
  type: BingoType;
  phase: BingoPhase;
  playerCount: number;
  regionFilters: BingoRegion[];
};

export type AvailableBingo = Omit<BingoSummary, "code">;

export type BingoRound = {
  id: number;
  number: number;
  bucket: string;
  startedAt: string | null;
  endsAt: string | null;
  song: BingoSong | null;
  myGuess: number | null;
};

export type BingoRoom = Omit<BingoSummary, "playerCount"> & {
  serverTime?: string;
  locked: boolean;
  durationSeconds: number | null;
  targetPoints: number;
  isDj: boolean;
  djPlayerId: string;
  mePlayerId: string;
  players: {
    id: string;
    name: string;
    scores: Record<string, number>;
    bingoCount: number;
    guest: boolean;
  }[];
  buckets: string[];
  winnerIds: string[];
  round: BingoRound | null;
  remainingSongs: number;
  playbackMode: "MANUAL" | "SPOTIFY";
  deviceId: string | null;
  playbackError: string | null;
};

// Keep a slow read alive. A burst of events needs at most one follow-up read.
export function bingoRefreshQueue(load: () => Promise<void>) {
  let running = false;
  let pending = false;
  let closed = false;

  async function refresh() {
    if (closed) return;
    if (running) {
      pending = true;
      return;
    }
    running = true;
    try {
      do {
        pending = false;
        await load();
      } while (pending && !closed);
    } finally {
      running = false;
    }
  }

  return {
    refresh,
    close() {
      closed = true;
    },
  };
}

export function bingoJoinBlock(room: AvailableBingo) {
  if (room.playerCount >= 50) return "Room full";
  if (room.phase === "PLAYING") return "Join after this song";
  return null;
}

export const bingoPath = "/musical-bingos";

export const bucketLabels: Record<string, string> = {
  TOTAL: "Total points",
  UP_TO_1969: "1969 and earlier",
  "1970_1989": "1970–1989",
  "1990_2009": "1990–2009",
  "2010_PLUS": "2010 onward",
  BRAZIL: "Brazil",
  LATAM: "Latin America",
  NORTH_AMERICA: "North America",
  EUROPE: "Europe",
  ASIA_EASTERN: "Asia / Eastern",
};

export const phaseLabels: Record<BingoPhase, string> = {
  LOBBY: "Waiting for the DJ",
  PREPARED: "Round ready",
  PLAYING: "Guessing open",
  REVEALED: "Answer revealed",
  FINISHED: "Game finished",
};

export function postJson(body?: unknown): RequestInit {
  return {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export function roomUrl(id: number) {
  return `/musical-bingo/${encodeURIComponent(id)}`;
}

export function bingoSettingsInput(form: FormData) {
  return {
    name: String(form.get("name") || "").trim(),
    durationSeconds: Number(form.get("durationSeconds")) || null,
    targetPoints: Number(form.get("targetPoints")),
  };
}

export function bingoRoomInput(form: FormData) {
  const type = form.get("type");
  return {
    ...bingoSettingsInput(form),
    ...(type === "YEARS" || type === "TOTAL" ? { type } : {}),
    regionFilters: [...new Set(form.getAll("regionFilters").map(String))],
    locked: form.get("locked") === "on",
    playbackMode: String(form.get("playbackMode") || "MANUAL"),
    deviceId: String(form.get("deviceId") || "") || null,
  };
}

export function bingoScoreCells(
  points: number,
  targetPoints: number,
): boolean[] {
  return Array.from({ length: targetPoints }, (_, index) => index < points);
}

export function bingoCountdownDeadline(
  endsAt: string | null,
  serverTime: string | undefined,
  receivedAt: number,
): number | null {
  if (!endsAt) return null;
  // Translate the server's deadline to the browser's monotonic clock.
  const now = serverTime ? Date.parse(serverTime) : Date.now();
  const remaining = Date.parse(endsAt) - now;
  return Number.isFinite(remaining) ? receivedAt + remaining : null;
}

export function bingoSecondsRemaining(deadline: number | null, now: number) {
  return deadline === null
    ? null
    : Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function bingoRevealedRound(room: Pick<BingoRoom, "phase" | "round">) {
  if (
    (room.phase !== "REVEALED" && room.phase !== "FINISHED") ||
    !room.round?.song
  )
    return null;
  return { ...room.round, song: room.round.song };
}

export function bingoRevealWinners(
  room: Pick<
    BingoRoom,
    "phase" | "round" | "winnerIds" | "players" | "djPlayerId"
  >,
) {
  if (!bingoRevealedRound(room)) return [];
  const ids = new Set(room.winnerIds);
  return room.players.filter(
    (player) => player.id !== room.djPlayerId && ids.has(player.id),
  );
}

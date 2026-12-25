"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useLanguage } from "@/components/language";
import { useSession } from "@/components/session";
import { Loading, Shell } from "@/components/shell";
import { api, ApiError, errorMessage } from "@/lib/api";
import {
  bingoPath,
  bingoRefreshQueue,
  bingoScoreCells,
  bingoCountdownDeadline,
  bingoSecondsRemaining,
  bingoRevealedRound,
  bingoRevealWinners,
  displaySongText,
  bingoSettingsInput,
  bingoModeLabels,
  bucketLabels,
  phaseLabels,
  postJson,
  type BingoRoom,
} from "@/lib/bingo";

type Action = (
  path: string,
  body?: unknown,
  method?: "POST" | "PUT",
) => Promise<BingoRoom | undefined>;
type Candidate = { id: string; name: string };
type TimedRoom = BingoRoom & { countdownDeadline: number | null };

function withCountdownDeadline(room: BingoRoom): TimedRoom {
  return {
    ...room,
    countdownDeadline: bingoCountdownDeadline(
      room.round?.endsAt ?? null,
      room.serverTime,
      performance.now(),
    ),
  };
}

function useCountdown(deadline: number | null) {
  const [remaining, setRemaining] = useState<number | null>(null);
  useEffect(() => {
    if (deadline === null) return;
    const tick = () =>
      setRemaining(bingoSecondsRemaining(deadline, performance.now()));
    const initial = setTimeout(tick, 0);
    const timer = setInterval(tick, 200);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [deadline]);
  return deadline === null ? null : remaining;
}

export function BingoRoomPage({
  id,
  presentation = false,
}: {
  id: string;
  presentation?: boolean;
}) {
  const { user, error: sessionError } = useSession();
  const { t } = useLanguage();
  const router = useRouter();
  const path = `${bingoPath}/${encodeURIComponent(id)}`;
  const [room, setRoom] = useState<TimedRoom | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [copied, setCopied] = useState(false);
  const revision = useRef(0);
  const pendingAction = useRef(false);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    let live = false;
    let halted = false;
    const queue = bingoRefreshQueue(async () => {
      if (halted || controller.signal.aborted) return;
      const version = ++revision.current;
      await api<BingoRoom>(path, { signal: controller.signal })
        .then((value) => {
          if (controller.signal.aborted || revision.current !== version) return;
          setRoom(withCountdownDeadline(value));
          setLoadError("");
        })
        .catch((err) => {
          if (controller.signal.aborted || revision.current !== version) return;
          if (err instanceof ApiError && [401, 403, 404].includes(err.status)) {
            halted = true;
            source.close();
            setConnected(false);
            setRoom(null);
            if (err.status === 401) router.replace("/auth");
          }
          setLoadError(errorMessage(err));
        });
    });
    const source = new EventSource(`/api/v1${path}/events`);
    // The server sends a room event on subscribe. Use REST directly if the proxy buffers it.
    const initial = setTimeout(queue.refresh, 350);
    source.addEventListener("room", () => {
      clearTimeout(initial);
      live = true;
      setConnected(true);
      void queue.refresh();
    });
    source.onerror = () => {
      clearTimeout(initial);
      live = false;
      setConnected(false);
      void queue.refresh();
    };
    const fallback = setInterval(() => {
      if (!live) void queue.refresh();
    }, 4000);
    const reconcile = setInterval(() => {
      if (live) void queue.refresh();
    }, 30000);
    return () => {
      queue.close();
      source.close();
      controller.abort();
      clearTimeout(initial);
      clearInterval(fallback);
      clearInterval(reconcile);
    };
  }, [path, router, user]);

  const act = useCallback<Action>(
    async (suffix, body, method = "POST") => {
      if (pendingAction.current) return;
      pendingAction.current = true;
      setBusy(true);
      setError("");
      try {
        const state = await api<BingoRoom>(`${path}${suffix}`, {
          ...postJson(body),
          method,
        });
        ++revision.current;
        setRoom(withCountdownDeadline(state));
        setLoadError("");
        return state;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401)
          router.replace("/auth");
        setError(errorMessage(err));
      } finally {
        pendingAction.current = false;
        setBusy(false);
      }
    },
    [path, router],
  );

  async function deleteRoom() {
    if (pendingAction.current) return;
    pendingAction.current = true;
    setBusy(true);
    setError("");
    try {
      await api<void>(path, { method: "DELETE" });
      ++revision.current;
      router.replace("/musical-bingo");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401)
        router.replace("/auth");
      setError(errorMessage(err));
    } finally {
      pendingAction.current = false;
      setBusy(false);
    }
  }

  async function copyCode() {
    if (!room) return;
    setCopied(false);
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
    } catch {
      setError(
        "Could not copy the room code. You can select it and copy it manually.",
      );
    }
  }

  if (!user) return <Loading error={t(sessionError)} />;

  if (presentation) {
    if (!room)
      return (
        <main className="bingo-presentation">
          <p role={loadError ? "alert" : "status"}>
            {t(loadError || "Loading room…")}
          </p>
        </main>
      );
    if (!room.isDj)
      return (
        <main className="bingo-presentation">
          <p role="alert">{t("Only the DJ can open the presentation view.")}</p>
          <Link href={`/musical-bingo/${encodeURIComponent(id)}`}>
            {t("Open room")}
          </Link>
        </main>
      );
    return (
      <PresentationBoard
        room={room}
        act={act}
        busy={busy}
        warning={loadError || (!connected ? "Reconnecting live scores…" : "")}
      />
    );
  }

  return (
    <Shell user={user}>
      <div className="bingo">
        <Link className="bingo-back" href="/musical-bingo">
          ← {t("Bingo lobby")}
        </Link>
        {!room ? (
          <section className="panel bingo-panel bingo-room-loading">
            <p role={loadError ? "alert" : "status"}>
              {t(loadError || "Loading room…")}
            </p>
          </section>
        ) : (
          <>
            <header className="bingo-hero bingo-room-header">
              <div>
                <h1>{room.name}</h1>
                <p>
                  {t("Song catalog")} · {t(bingoModeLabels[room.type])} ·{" "}
                  {room.regionFilters.length
                    ? room.regionFilters
                        .map((region) => t(bucketLabels[region]))
                        .join(", ")
                    : t("All regions")}{" "}
                  ·{" "}
                  {t(
                    room.type === "TOTAL"
                      ? "{count} total points for bingo"
                      : "{count} points in a category to win",
                    { count: room.targetPoints },
                  )}
                </p>
              </div>
              <div className="bingo-room-code">
                <span>{t("Room code")}</span>
                <strong>{room.code}</strong>
                <button className="bingo-text-button" onClick={copyCode}>
                  {t(copied ? "Copied!" : "Copy code")}
                </button>
              </div>
            </header>
            {room.isDj && (
              <a
                className="button secondary bingo-present-link"
                href={`/musical-bingo/${encodeURIComponent(id)}/presentation`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("Open presentation view")}
              </a>
            )}
            <div className="bingo-status">
              <span>
                <span
                  className={`bingo-dot ${connected ? "is-connected" : ""}`}
                  aria-hidden="true"
                />{" "}
                {t(connected ? "Live updates" : "Refreshing room")}
              </span>
              <span>
                {t("Songs remaining: {count}", { count: room.remainingSongs })}
              </span>
            </div>
            {(error || loadError) && (
              <p className="error bingo-message" role="alert">
                {t(error || loadError)}
              </p>
            )}
            <div className="bingo-game-grid">
              <div>
                {room.isDj && (
                  <RoomSettings
                    key={JSON.stringify([
                      room.name,
                      room.type,
                      room.durationSeconds,
                      room.targetPoints,
                      room.playbackMode,
                      room.deviceId,
                      room.phase,
                    ])}
                    room={room}
                    act={act}
                    busy={busy}
                    onDelete={deleteRoom}
                  />
                )}
                <RoundPanel
                  key={room.round?.id ?? "lobby"}
                  room={room}
                  act={act}
                  busy={busy}
                />
                {room.isDj &&
                  (room.phase === "LOBBY" || room.phase === "REVEALED") && (
                    <DjManagement
                      key={room.phase}
                      room={room}
                      path={path}
                      act={act}
                      busy={busy}
                    />
                  )}
              </div>
              <Scoreboard room={room} act={act} busy={busy} />
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}

function RoundPanel({
  room,
  act,
  busy,
}: {
  room: TimedRoom;
  act: Action;
  busy: boolean;
}) {
  const { t } = useLanguage();
  const { round } = room;
  const [guess, setGuess] = useState("");
  const [file, setFile] = useState("");
  const [audioError, setAudioError] = useState("");
  const [starting, setStarting] = useState(false);
  const [bingoCelebrationPlayers, setBingoCelebrationPlayers] = useState<
    string[] | null
  >(null);
  const audio = useRef<HTMLAudioElement>(null);
  const playbackUrl = useRef("");
  const continueButton = useRef<HTMLButtonElement>(null);
  const previousBingoCounts = useRef(
    new Map(room.players.map((player) => [player.id, player.bingoCount || 0])),
  );
  const playing = room.phase === "PLAYING";
  const prepared = room.phase === "PREPARED";
  const revealed = room.phase === "REVEALED" || room.phase === "FINISHED";
  const endsAt = round?.endsAt;
  const deadline = playing ? room.countdownDeadline : null;
  const remaining = useCountdown(deadline);

  useEffect(() => {
    const previousCounts = previousBingoCounts.current;
    const newWinners = room.players
      .filter(
        (player) =>
          previousCounts.has(player.id) &&
          (player.bingoCount || 0) > (previousCounts.get(player.id) || 0),
      )
      .map((player) => player.name);
    previousBingoCounts.current = new Map(
      room.players.map((player) => [player.id, player.bingoCount || 0]),
    );
    if (newWinners.length) setBingoCelebrationPlayers(newWinners);
  }, [room.players]);

  useEffect(() => {
    if (bingoCelebrationPlayers) continueButton.current?.focus();
  }, [bingoCelebrationPlayers]);
  useEffect(() => {
    const player = audio.current;
    return () => {
      player?.pause();
    };
  }, [file]);

  useEffect(
    () => () => {
      if (playbackUrl.current) URL.revokeObjectURL(playbackUrl.current);
    },
    [],
  );

  useEffect(() => {
    if (!playing) {
      if (!prepared) audio.current?.pause();
      return;
    }
    if (deadline === null) return;
    const stop = setTimeout(
      () => audio.current?.pause(),
      Math.max(0, deadline - performance.now()),
    );
    return () => clearTimeout(stop);
  }, [deadline, playing, prepared]);

  function selectAudio(next: File | undefined) {
    audio.current?.pause();
    if (playbackUrl.current) URL.revokeObjectURL(playbackUrl.current);
    playbackUrl.current = next ? URL.createObjectURL(next) : "";
    setFile(playbackUrl.current);
    setAudioError("");
  }

  async function startRound() {
    if (!round || starting || busy) return;
    setStarting(true);
    setAudioError("");
    try {
      if (room.playbackMode !== "SPOTIFY" && file && audio.current) {
        audio.current.currentTime = 0;
        await audio.current.play();
      }
      const state = await act("/rounds/start", { roundId: round.id });
      if (!state || state.phase !== "PLAYING") {
        audio.current?.pause();
      } else if (file && audio.current?.ended) {
        await act("/rounds/finish", { roundId: round.id });
      }
    } catch {
      setAudioError(
        "Your browser could not play this audio file. Try another file or play it on your device.",
      );
    } finally {
      setStarting(false);
    }
  }

  async function finishRound() {
    if (!round) return;
    audio.current?.pause();
    await act("/rounds/finish", { roundId: round.id });
  }

  async function submitGuess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!round || !guess) return;
    const state = await act("/guess", {
      roundId: round.id,
      year: Number(guess),
    });
    if (state) setGuess("");
  }

  const winners = room.players.filter((player) =>
    room.winnerIds.includes(player.id),
  );
  const hasGuess = round?.myGuess != null;
  return (
    <section className="panel bingo-panel bingo-round">
      <div className="bingo-round-heading">
        <div>
          <p className="bingo-phase">{t(phaseLabels[room.phase])}</p>
          <h2>
            {round
              ? t("Round {number}", { number: round.number })
              : t("Before the first round")}
          </h2>
        </div>
        {playing && (
          <span className="bingo-vinyl" aria-hidden="true">
            <span className="bingo-vinyl-label" />
          </span>
        )}
        {playing && endsAt && (
          <span className="bingo-timer" aria-label={t("Seconds remaining")}>
            {remaining === null ? "…" : `${remaining}s`}
          </span>
        )}
      </div>
      {round && (
        <p className="bingo-category">
          {room.type === "TOTAL"
            ? t("All years")
            : t(bucketLabels[round.bucket] ?? round.bucket)}
        </p>
      )}
      {room.phase === "LOBBY" && (
        <p className="muted">
          {t(
            room.isDj
              ? "Share the room code, then prepare the first song."
              : "The DJ will prepare the first song when everyone is ready.",
          )}
        </p>
      )}
      {prepared && !room.isDj && (
        <p className="muted">
          {t("Get ready. You can guess as soon as the DJ starts playback.")}
        </p>
      )}
      {playing && !room.isDj && (
        <>
          {hasGuess && (
            <p className="bingo-guess-saved" role="status">
              {t("Your guess: {year}", { year: round.myGuess! })}
            </p>
          )}
          <form className="bingo-inline" onSubmit={submitGuess}>
            <label>
              {t("What year did this song come out?")}
              <input
                inputMode="numeric"
                type="number"
                min={1900}
                max={new Date().getUTCFullYear()}
                required
                value={guess}
                placeholder={hasGuess ? String(round.myGuess) : undefined}
                onChange={(event) => setGuess(event.target.value)}
              />
            </label>
            <button className="button" disabled={busy || remaining === 0}>
              {t(hasGuess ? "Update guess" : "Submit guess")}
            </button>
          </form>
        </>
      )}
      {revealed && hasGuess && (
        <p className="bingo-guess-saved">
          {t("Your guess: {year}", { year: round.myGuess! })}
        </p>
      )}
      {revealed && round?.song && (
        <div className="bingo-reveal">
          <strong>{round.song.year}</strong>
          <div>
            <h3>{displaySongText(round.song.name)}</h3>
            {room.playbackMode === "SPOTIFY" && round.song.link && (
              <a href={round.song.link} target="_blank" rel="noreferrer">
                {t("Open in Spotify")}
              </a>
            )}
            <p>
              {displaySongText(round.song.artist)} ·{" "}
              {t(bucketLabels[round.song.region])}
            </p>
          </div>
        </div>
      )}
      {winners.length > 0 &&
        (room.phase === "REVEALED" ||
          room.phase === "FINISHED" ||
          room.phase === "LOBBY") && (
          <div className="bingo-winner" role="status">
            <h3>{t("Bingo!")}</h3>
            <p>{winners.map((player) => player.name).join(", ")}</p>
            <p>
              {t(
                "Bingo scores reset to zero. Everyone else keeps their points.",
              )}
            </p>
          </div>
        )}
      {room.phase === "FINISHED" && (
        <div className="bingo-winner" role="status">
          <h3>{t("Catalog complete")}</h3>
          <p>{t("All songs have been played.")}</p>
        </div>
      )}
      {bingoCelebrationPlayers && (
        <div className="bingo-celebration-backdrop">
          <section
            className="bingo-celebration"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bingo-celebration-title"
          >
            <div className="bingo-fireworks" aria-hidden="true" />
            <p className="bingo-celebration-kicker">{t("Bingo!")}</p>
            <h2 id="bingo-celebration-title">
              {t("{players} got a bingo!", {
                players: bingoCelebrationPlayers.join(", "),
              })}
            </h2>
            <button
              ref={continueButton}
              className="button"
              type="button"
              onClick={() => setBingoCelebrationPlayers(null)}
            >
              {t("Continue")}
            </button>
          </section>
        </div>
      )}
      {room.isDj && (room.phase === "LOBBY" || room.phase === "REVEALED") && (
        <button
          className="button"
          disabled={busy || !room.remainingSongs || room.players.length < 2}
          type="button"
          onClick={() => void act("/rounds/prepare")}
        >
          {t("Prepare next song")}
        </button>
      )}
      {room.isDj && room.phase === "LOBBY" && room.players.length < 2 && (
        <p className="muted">
          {t("Add at least one player before preparing a song.")}
        </p>
      )}
      {room.isDj && (prepared || playing) && (
        <div className="bingo-deck">
          {round?.song && (
            <div className="bingo-deck-track">
              <span>{t("DJ only")}</span>
              <strong>{displaySongText(round.song.name)}</strong>
              {room.playbackMode === "SPOTIFY" && round.song.link && (
                <a href={round.song.link} target="_blank" rel="noreferrer">
                  {t("Open in Spotify")}
                </a>
              )}
              <p>
                {displaySongText(round.song.artist)} · {round.song.year}
              </p>
            </div>
          )}
          {room.playbackMode !== "SPOTIFY" && (
            <>
              <label>
                {t("Local audio file (optional)")}
                <input
                  type="file"
                  accept="audio/*"
                  onChange={(event) => selectAudio(event.target.files?.[0])}
                  disabled={starting}
                />
              </label>
              <p className="muted">
                {t(
                  "Play audio on the DJ’s device. Open guesses when the music starts.",
                )}
              </p>
            </>
          )}
          {room.playbackMode === "SPOTIFY" && (
            <p className="muted">
              {t("The game controls playback on the DJ Spotify device.")}
            </p>
          )}
          {room.playbackError && (
            <p className="error" role="alert">
              {t(room.playbackError)}
            </p>
          )}
          {audioError && (
            <p className="error bingo-message" role="alert">
              {t(audioError)}
            </p>
          )}
          {room.playbackMode !== "SPOTIFY" && (
            <audio
              ref={audio}
              controls={Boolean(file) && playing && remaining !== 0}
              aria-label={t("DJ audio playback")}
              src={file || undefined}
              preload="metadata"
              onEnded={() => {
                if (playing) void finishRound();
              }}
            />
          )}
          {prepared && (
            <button
              className="button"
              type="button"
              disabled={busy || starting}
              onClick={() => void startRound()}
            >
              {t("Start round")}
            </button>
          )}
          {playing && (
            <button
              className="button"
              type="button"
              disabled={busy}
              onClick={() => void finishRound()}
            >
              {t("Stop and reveal")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function PresentationBoard({
  room,
  act,
  busy,
  warning,
}: {
  room: TimedRoom;
  act: Action;
  busy: boolean;
  warning: string;
}) {
  const { t } = useLanguage();
  const screen = useRef<HTMLElement>(null);
  const [error, setError] = useState("");
  const revealedRound = bingoRevealedRound(room);
  async function fullscreen() {
    setError("");
    try {
      if (!screen.current?.requestFullscreen) throw new Error();
      await screen.current.requestFullscreen();
    } catch {
      setError(
        "Could not enter fullscreen. Use your browser’s fullscreen option.",
      );
    }
  }
  return (
    <main ref={screen} className="bingo-presentation">
      <div className="bingo-presentation-tools">
        <button
          className="button secondary"
          type="button"
          onClick={() => void fullscreen()}
        >
          {t("Enter fullscreen")}
        </button>
        <p>{t("Press Esc to leave fullscreen.")}</p>
      </div>
      {(warning || error) && (
        <p className="bingo-presentation-warning" role="status">
          {t(error || warning)}
        </p>
      )}
      <Scoreboard room={room} act={act} busy={busy} presentation />
      {revealedRound && (
        <PresentationSongReveal
          key={revealedRound.id}
          song={revealedRound.song}
          winners={bingoRevealWinners(room)}
        />
      )}
    </main>
  );
}

function PresentationSongReveal({
  song,
  winners,
}: {
  song: NonNullable<BingoRoom["round"]>["song"];
  winners: BingoRoom["players"];
}) {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), 10_000);
    return () => clearTimeout(timer);
  }, []);
  if (!visible || !song) return null;
  const bingo = winners.length > 0;
  return (
    <div className={`bingo-song-reveal-backdrop ${bingo ? "is-bingo" : ""}`}>
      {bingo && <BingoRevealConfetti />}
      <section
        className={`bingo-song-reveal ${bingo ? "is-bingo" : ""}`}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <p className="bingo-song-reveal-kicker">
          {t(bingo ? "Bingo!" : "Song revealed")}
        </p>
        <div className="bingo-song-reveal-content">
          <div className="bingo-song-reveal-details">
            <strong className="bingo-song-reveal-year">{song.year}</strong>
            <h2>{displaySongText(song.name)}</h2>
            <p className="bingo-song-reveal-artist">
              {displaySongText(song.artist)}
            </p>
          </div>
          {bingo && (
            <div
              className="bingo-reveal-award"
              aria-label={t("Bingo winners for this song")}
            >
              <div className="bingo-golden-vinyl">
                <div className="bingo-golden-vinyl-label">
                  <span className="bingo-golden-vinyl-caption">
                    {t("Bingo!")}
                  </span>
                </div>
              </div>
              <p>{t("Bingo with this song")}</p>
              <ul className="bingo-reveal-winner-names">
                {winners.map((player) => (
                  <li key={player.id}>{player.name}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <span className="bingo-song-reveal-lifetime" aria-hidden="true" />
      </section>
    </div>
  );
}

function BingoRevealConfetti() {
  const colors = ["--gold", "--cream", "--rust", "--muted", "--white"];
  return (
    <div className="bingo-reveal-confetti" aria-hidden="true">
      {Array.from({ length: 56 }, (_, index) => (
        <span
          key={index}
          style={{
            left: `${(index * 37) % 100}%`,
            background: `var(${colors[index % colors.length]})`,
            animationDelay: `${(index % 10) * 0.13}s`,
            animationDuration: `${3 + (index % 5) * 0.35}s`,
            width: `${7 + (index % 4) * 2}px`,
            height: `${12 + (index % 3) * 4}px`,
            borderRadius: index % 3 === 0 ? "50%" : "2px",
          }}
        />
      ))}
    </div>
  );
}

function ScoreboardPlayback({
  round,
  category,
  deadline,
}: {
  round: NonNullable<BingoRoom["round"]>;
  category: string;
  deadline: number | null;
}) {
  const endsAt = round.endsAt;
  const { t } = useLanguage();
  const remaining = useCountdown(deadline);
  return (
    <div className="bingo-scoreboard-playback" aria-label={t("Song playing")}>
      <span className="bingo-vinyl" aria-hidden="true">
        <span className="bingo-vinyl-label" />
      </span>
      <span
        className="bingo-timer"
        aria-label={t(endsAt ? "Seconds remaining" : "Manual stop")}
      >
        {endsAt
          ? remaining === null
            ? "…"
            : `${remaining}s`
          : t("Manual stop")}
      </span>
      <div className="bingo-scoreboard-round">
        <span className="bingo-category">{category}</span>
        <p>{t("Round {number}", { number: round.number })}</p>
      </div>
    </div>
  );
}

function Scoreboard({
  room,
  act,
  busy,
  presentation = false,
}: {
  room: TimedRoom;
  act: Action;
  busy: boolean;
  presentation?: boolean;
}) {
  const { t } = useLanguage();
  const presentationYears: Record<string, string> = {
    UP_TO_1969: "<60's",
    "1970_1989": "70's ~ 80's",
    "1990_2009": "90's ~ 2000's",
    "2010_PLUS": "2010's+",
  };
  const categoryLabel = (bucket: string) =>
    presentation
      ? presentationYears[bucket] || t(bucketLabels[bucket] ?? bucket)
      : t(bucketLabels[bucket] ?? bucket);
  const canAdjust =
    room.phase === "LOBBY" ||
    room.phase === "REVEALED" ||
    room.phase === "FINISHED";
  return (
    <section className="panel bingo-panel bingo-scores" data-mode={room.type}>
      <div className="bingo-scoreboard-heading">
        <h2>{t("Scoreboard")}</h2>
        {presentation && room.phase === "PLAYING" && room.round && (
          <ScoreboardPlayback
            key={`${room.round?.id}:${room.round?.endsAt}`}
            round={room.round}
            category={
              room.type === "TOTAL"
                ? t("All years")
                : categoryLabel(room.round.bucket)
            }
            deadline={room.countdownDeadline}
          />
        )}
      </div>
      {presentation &&
        room.players.every((player) => player.id === room.djPlayerId) && (
          <p>{t("Waiting for players…")}</p>
        )}
      <ul className="bingo-score-list">
        {room.players
          .filter((player) => !presentation || player.id !== room.djPlayerId)
          .map((player) => (
            <li
              key={player.id}
              className={
                room.winnerIds.includes(player.id) ? "bingo-score-winner" : ""
              }
            >
              <h3>
                {player.name}
                {!presentation && player.id === room.mePlayerId && (
                  <span>{t("You")}</span>
                )}
              </h3>
              {!presentation && player.guest && (
                <p className="muted">
                  {t("Room-only player · Points managed by the DJ")}
                </p>
              )}
              {player.id !== room.djPlayerId && (
                <p>{t("Bingos: {count}", { count: player.bingoCount || 0 })}</p>
              )}
              {player.id === room.djPlayerId ? (
                <p className="muted">DJ</p>
              ) : (
                <dl
                  style={
                    presentation
                      ? {
                          gridTemplateColumns: `repeat(${room.buckets.length}, minmax(0, 1fr))`,
                        }
                      : undefined
                  }
                >
                  {room.buckets.map((bucket) => (
                    <div key={bucket}>
                      <dt>{categoryLabel(bucket)}</dt>
                      <dd className="bingo-score-controls">
                        {room.isDj && !presentation && (
                          <button
                            type="button"
                            className="bingo-score-step"
                            aria-label={t(
                              "Remove 1 point from {player} in {category}",
                              {
                                player: player.name,
                                category: t(bucketLabels[bucket] ?? bucket),
                              },
                            )}
                            disabled={
                              busy ||
                              !canAdjust ||
                              (player.scores[bucket] ?? 0) <= 0
                            }
                            onClick={() =>
                              void act("/scores", {
                                playerId: player.id,
                                bucket,
                                delta: -1,
                              })
                            }
                          >
                            −
                          </button>
                        )}
                        {presentation ? (
                          <div
                            className="bingo-score-bar"
                            style={{
                              height: `${Math.min(280, room.targetPoints * 25)}px`,
                              gap: `${Math.min(7, 80 / Math.max(1, room.targetPoints))}px`,
                            }}
                            role="progressbar"
                            aria-label={`${player.name}: ${categoryLabel(bucket)}`}
                            aria-valuemin={0}
                            aria-valuemax={Math.max(1, room.targetPoints)}
                            aria-valuenow={Math.min(
                              Math.max(0, player.scores[bucket] ?? 0),
                              Math.max(1, room.targetPoints),
                            )}
                            aria-valuetext={t("{points} of {target} points", {
                              points: player.scores[bucket] ?? 0,
                              target: room.targetPoints,
                            })}
                          >
                            {bingoScoreCells(
                              player.scores[bucket] ?? 0,
                              room.targetPoints,
                            ).map((filled, index) => (
                              <span
                                key={index}
                                className="bingo-score-segment"
                                data-filled={filled}
                                aria-hidden="true"
                              />
                            ))}
                          </div>
                        ) : (
                          <output
                            className="bingo-score-value"
                            aria-live="polite"
                          >
                            {player.scores[bucket] ?? 0}
                            <span> / {room.targetPoints}</span>
                          </output>
                        )}
                        {room.isDj && !presentation && (
                          <button
                            type="button"
                            className="bingo-score-step"
                            aria-label={t(
                              "Add 1 point to {player} in {category}",
                              {
                                player: player.name,
                                category: t(bucketLabels[bucket] ?? bucket),
                              },
                            )}
                            disabled={busy || !canAdjust}
                            onClick={() =>
                              void act("/scores", {
                                playerId: player.id,
                                bucket,
                                delta: 1,
                              })
                            }
                          >
                            +
                          </button>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
      </ul>
    </section>
  );
}

function DjManagement({
  room,
  path,
  act,
  busy,
}: {
  room: BingoRoom;
  path: string;
  act: Action;
  busy: boolean;
}) {
  const { t } = useLanguage();
  const [guestName, setGuestName] = useState("");
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [error, setError] = useState("");
  const [opened, setOpened] = useState(false);

  async function loadCandidates() {
    if (candidates) return;
    setError("");
    try {
      setCandidates(await api<Candidate[]>(`${path}/candidates`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function addPlayer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const userId = String(new FormData(event.currentTarget).get("userId"));
    const state = await act("/players", { userId });
    if (state)
      setCandidates(
        (current) =>
          current?.filter((candidate) => candidate.id !== userId) ?? null,
      );
  }

  async function addGuest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const state = await act("/guests", { name: guestName.trim() });
    if (state) {
      setGuestName("");
    }
  }

  return (
    <details
      className="panel bingo-panel bingo-manage"
      open={opened}
      onToggle={(event) => {
        const open = event.currentTarget.open;
        setOpened(open);
        if (open) void loadCandidates();
      }}
    >
      <summary>{t("Manage players")}</summary>
      <div className="bingo-stack">
        {error && (
          <p className="error bingo-message" role="alert">
            {t(error)}
          </p>
        )}
        {room.phase !== "FINISHED" && (
          <>
            <form className="bingo-inline" onSubmit={addPlayer}>
              <label>
                {t("Registered player")}
                <select name="userId" required defaultValue="">
                  <option disabled value="">
                    {t(
                      candidates?.length
                        ? "Choose a player"
                        : candidates
                          ? "No players to add"
                          : "Loading players…",
                    )}
                  </option>
                  {candidates?.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="button secondary"
                disabled={busy || !candidates?.length}
              >
                {t("Add player")}
              </button>
            </form>
            <form className="bingo-stack" onSubmit={addGuest}>
              <h3>{t("Add a player without an account")}</h3>
              <p className="muted">
                {t(
                  "This player belongs only to this room. The DJ manages their points, and deleting the room deletes the player.",
                )}
              </p>
              <label>
                {t("Player name")}
                <input
                  name="guestName"
                  value={guestName}
                  onChange={(event) => setGuestName(event.target.value)}
                  required
                  maxLength={100}
                  autoComplete="off"
                />
              </label>
              <button
                className="button secondary"
                disabled={
                  busy || !guestName.trim() || room.players.length >= 50
                }
              >
                {t("Add room player")}
              </button>
            </form>
          </>
        )}
      </div>
    </details>
  );
}

function RoomSettings({
  room,
  act,
  busy,
  onDelete,
}: {
  room: BingoRoom;
  act: Action;
  busy: boolean;
  onDelete: () => Promise<void>;
}) {
  const { t } = useLanguage();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editable = room.phase === "LOBBY" || room.phase === "REVEALED";
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await act("/settings", bingoSettingsInput(form), "PUT");
  }
  return (
    <details className="panel bingo-panel bingo-manage">
      <summary>{t("Room settings")}</summary>
      <div className="bingo-stack">
        <div className="bingo-stack">
          <p role="status">
            {t(room.locked ? "Room locked" : "Room unlocked")}
          </p>
          <p className="muted">
            {t("Players who have joined keep access when the room is locked.")}
          </p>
          <button
            className="button secondary"
            type="button"
            disabled={busy}
            aria-pressed={room.locked}
            onClick={() => void act("/lock", { locked: !room.locked }, "PUT")}
          >
            {t(room.locked ? "Unlock room" : "Lock room")}
          </button>
        </div>
        {editable ? (
          <form className="bingo-stack" onSubmit={save}>
            <label>
              {t("Room name")}
              <input
                name="name"
                required
                maxLength={120}
                defaultValue={room.name}
              />
            </label>
            <div className="bingo-fields">
              <label>
                {t("Song duration")}
                <select
                  name="durationSeconds"
                  defaultValue={room.durationSeconds || 0}
                >
                  <option value={30}>30 s</option>
                  <option value={45}>45 s</option>
                  <option value={60}>1 min</option>
                  <option value={0}>{t("Stop manually")}</option>
                </select>
              </label>
              <label>
                {t("Points to bingo")}
                <input
                  type="number"
                  name="targetPoints"
                  required
                  min={1}
                  max={100}
                  step={1}
                  defaultValue={room.targetPoints}
                />
              </label>
            </div>

            <p className="muted">
              {t(
                "Settings apply to the next round. Reaching the target awards a bingo and resets only that player’s scores.",
              )}
            </p>
            <button className="button" disabled={busy}>
              {t("Save settings")}
            </button>
          </form>
        ) : (
          <p className="muted">
            {t(
              room.phase === "FINISHED"
                ? "Finished games cannot be edited."
                : "Settings can be changed between rounds. Finish the current round first.",
            )}
          </p>
        )}
        <div className="bingo-stack">
          <h3>{t("Delete room")}</h3>
          <p className="muted">
            {t(
              "Deleting removes this room, its players, guesses and scores. This cannot be undone.",
            )}
          </p>
          {room.phase === "PLAYING" && room.playbackMode === "SPOTIFY" && (
            <p className="muted">
              {t("Spotify playback must stop before the room can be deleted.")}
            </p>
          )}
          {!confirmDelete ? (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              {t("Delete room")}
            </button>
          ) : (
            <div
              className="bingo-stack"
              role="group"
              aria-label={t("Confirm room deletion")}
            >
              <p>{t("Permanently delete this room?")}</p>
              <div className="bingo-buttons">
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => void onDelete()}
                >
                  {t("Yes, delete room")}
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                >
                  {t("Cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}

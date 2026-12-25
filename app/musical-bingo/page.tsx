"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useLanguage } from "@/components/language";
import { useSession } from "@/components/session";
import { Loading, Shell } from "@/components/shell";
import { api, ApiError, errorMessage } from "@/lib/api";
import {
  bingoPath,
  bingoJoinBlock,
  bingoRoomInput,
  bingoModeLabels,
  bingoRegions,
  bucketLabels,
  phaseLabels,
  postJson,
  roomUrl,
  type BingoRoom,
  type BingoSummary,
  type AvailableBingo,
} from "@/lib/bingo";
import "./bingo.css";
import { SpotifySetup, SpotifyConnectionNotice } from "./spotify";

export default function MusicalBingoPage() {
  const { user, error: sessionError } = useSession();
  const { t } = useLanguage();
  const router = useRouter();
  const [available, setAvailable] = useState<AvailableBingo[]>([]);
  const [rooms, setRooms] = useState<BingoSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    Promise.all([
      api<BingoSummary[]>(bingoPath, { signal: controller.signal }),
      api<AvailableBingo[]>(`${bingoPath}/available`, {
        signal: controller.signal,
      }),
    ])
      .then(([mine, open]) => {
        setRooms(mine);
        setAvailable(open);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401)
          router.replace("/auth");
        setLoadError(errorMessage(err));
      });
    return () => controller.abort();
  }, [router, user]);

  // Re-enable the join button when the answer is revealed, even if the player stays here.
  const waiting = available.some((room) => bingoJoinBlock(room) !== null);
  useEffect(() => {
    if (!user || !waiting) return;
    const controller = new AbortController();
    let loading = false;
    async function checkRooms() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const open = await api<AvailableBingo[]>(`${bingoPath}/available`, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setAvailable(open);
      } catch {
        // Keep the last list while the network recovers.
      } finally {
        loading = false;
      }
    }
    const timer = setInterval(checkRooms, 6000);
    document.addEventListener("visibilitychange", checkRooms);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", checkRooms);
    };
  }, [user, waiting]);

  async function submit(path: string, payload: unknown) {
    setBusy(true);
    setError("");
    try {
      const room = await api<BingoRoom>(
        `${bingoPath}${path}`,
        postJson(payload),
      );
      router.push(roomUrl(room.id));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401)
        router.replace("/auth");
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void submit("/join", {
      code: String(form.get("code")).trim().toUpperCase(),
    });
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void submit("", bingoRoomInput(form));
  }

  if (!user) return <Loading error={t(sessionError)} />;

  return (
    <Shell user={user}>
      <div className="bingo">
        <header className="bingo-hero">
          <div>
            <h1>{t("Musical Bingo")}</h1>
            <p>
              {t(
                "Guess the release year, make bingos, and keep playing until every song has played.",
              )}
            </p>
          </div>
          <div className="bingo-record" aria-hidden="true" />
        </header>
        <SpotifyConnectionNotice />
        {error && (
          <p className="error bingo-message" role="alert">
            {t(error)}
          </p>
        )}
        <div className="bingo-lobby">
          <section className="panel bingo-panel">
            <h2>{t("Join a room")}</h2>
            <form className="bingo-inline" onSubmit={join}>
              <label>
                {t("Room code")}
                <input
                  name="code"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                  maxLength={24}
                  placeholder="ABC123"
                />
              </label>
              <button className="button" disabled={busy}>
                {t("Join game")}
              </button>
            </form>
          </section>
          <section className="panel bingo-panel">
            <h2>{t("Host a game")}</h2>
            <p className="muted">
              {t("Choose the rules. You’ll be the DJ for this room.")}
            </p>
            <button
              className="button"
              type="button"
              onClick={() => setCreating(!creating)}
              aria-expanded={creating}
              aria-controls="bingo-setup"
            >
              {t(creating ? "Hide game setup" : "Set up a room")}
            </button>
          </section>
        </div>
        {creating && (
          <section className="panel bingo-panel bingo-setup" id="bingo-setup">
            <h2>{t("Create a room")}</h2>
            <form className="bingo-stack" onSubmit={create}>
              <label className="bingo-lock-option">
                <input type="checkbox" name="locked" />
                {t("Lock room (join by code only)")}
              </label>
              <p className="muted">
                {t(
                  "Players who have joined keep access when the room is locked.",
                )}
              </p>
              <div className="bingo-fields">
                <label>
                  {t("Room name")}
                  <input name="name" maxLength={120} required />
                </label>
                <label>
                  {t("Round length")}
                  <select name="durationSeconds" defaultValue="30">
                    <option value="30">{t("30 seconds")}</option>
                    <option value="45">{t("45 seconds")}</option>
                    <option value="60">{t("1 minute")}</option>
                    <option value="0">{t("Stop manually")}</option>
                  </select>
                </label>
                <label>
                  {t("Points to bingo")}
                  <input
                    type="number"
                    name="targetPoints"
                    min={1}
                    max={100}
                    step={1}
                    defaultValue={3}
                    required
                  />
                </label>
              </div>
              <fieldset className="bingo-region-filters">
                <legend>{t("Game mode")}</legend>
                <div className="bingo-region-options bingo-mode-options">
                  {Object.entries(bingoModeLabels).map(([mode, label]) => (
                    <label key={mode}>
                      <input
                        type="radio"
                        name="type"
                        value={mode}
                        defaultChecked={mode === "YEARS"}
                      />
                      <span>
                        <strong>{t(label)}</strong>
                        {t(
                          mode === "TOTAL"
                            ? "Every correct year counts toward the same target."
                            : "Reach the target within one year range.",
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset
                className="bingo-region-filters"
                aria-describedby="region-filter-hint"
              >
                <legend>{t("Song region filter")}</legend>
                <p className="muted" id="region-filter-hint">
                  {t(
                    "Select one or more regions. Leave all unchecked to include every region.",
                  )}
                </p>
                <div className="bingo-region-options">
                  {bingoRegions.map((region) => (
                    <label key={region}>
                      <input
                        type="checkbox"
                        name="regionFilters"
                        value={region}
                      />
                      {t(bucketLabels[region])}
                    </label>
                  ))}
                </div>
              </fieldset>
              <SpotifySetup />
              <p className="muted">
                {t(
                  "Songs come from the shared catalog and match the selected regions.",
                )}
              </p>
              <button className="button bingo-action" disabled={busy}>
                {t(busy ? "Creating room…" : "Create room")}
              </button>
            </form>
          </section>
        )}
        <section className="panel bingo-panel bingo-rooms">
          <h2>{t("Available rooms")}</h2>
          <p className="muted">
            {t("Join an unlocked room, or use a code to join a locked room.")}
          </p>
          {available.length === 0 ? (
            <p className="muted">{t("No unlocked rooms available.")}</p>
          ) : (
            <ul className="bingo-room-list">
              {available.map((room) => (
                <li key={room.id}>
                  <div>
                    <h3>{room.name}</h3>
                    <p className="muted">
                      {t(phaseLabels[room.phase])} ·{" "}
                      {t(bingoModeLabels[room.type])} ·{" "}
                      {t("Players: {count}", { count: room.playerCount })} ·{" "}
                      {room.regionFilters.length
                        ? room.regionFilters
                            .map((region) => t(bucketLabels[region]))
                            .join(", ")
                        : t("All regions")}
                    </p>
                  </div>
                  <button
                    className="button secondary"
                    disabled={busy || bingoJoinBlock(room) !== null}
                    onClick={() => void submit(`/${room.id}/join`, undefined)}
                  >
                    {t(bingoJoinBlock(room) ?? "Join game")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel bingo-panel bingo-rooms">
          <h2>{t("Your rooms")}</h2>
          {loadError ? (
            <p className="error bingo-message" role="alert">
              {t(loadError)}
            </p>
          ) : rooms === null ? (
            <p role="status">{t("Loading rooms…")}</p>
          ) : rooms.length === 0 ? (
            <p className="muted">
              {t("Create or join a room to get started.")}
            </p>
          ) : (
            <ul className="bingo-room-list">
              {rooms.map((room) => (
                <li key={room.id}>
                  <div>
                    <h3>{room.name}</h3>
                    <p className="muted">
                      {t(phaseLabels[room.phase])} ·{" "}
                      {t(bingoModeLabels[room.type])} ·{" "}
                      {t("Players: {count}", { count: room.playerCount })} ·{" "}
                      {room.regionFilters.length
                        ? room.regionFilters
                            .map((region) => t(bucketLabels[region]))
                            .join(", ")
                        : t("All regions")}
                    </p>
                  </div>
                  <Link className="button secondary" href={roomUrl(room.id)}>
                    {t("Open room")}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Shell>
  );
}

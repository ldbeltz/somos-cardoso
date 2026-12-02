"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "@/components/language";
import { spotifyConnectionNotice } from "@/lib/spotify";
import { api, errorMessage } from "@/lib/api";
import { postJson } from "@/lib/bingo";

type Device = {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  isRestricted: boolean;
};
type Status = {
  configured: boolean;
  connected: boolean;
  displayName?: string;
  premium?: boolean;
};
export function SpotifyDevices({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  const [devices, setDevices] = useState<Device[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      setDevices(await api<Device[]>("/spotify/devices"));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="bingo-stack">
      <p className="muted">
        {t(
          "Open Spotify on the DJ computer, then refresh devices. Spotify Premium is required.",
        )}
      </p>
      <label>
        {t("Spotify device")}
        <select
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          required
        >
          <option value="">{t("Choose a device")}</option>
          {value && !devices.some((d) => d.id === value) && (
            <option value={value}>
              {t("Saved device — refresh to check")}
            </option>
          )}
          {devices.map((d) => (
            <option key={d.id} value={d.id} disabled={d.isRestricted}>
              {d.name} ({d.type}){d.isActive ? " •" : ""}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="button secondary"
        disabled={disabled || busy}
        onClick={() => void refresh()}
      >
        {t(busy ? "Loading…" : "Refresh devices")}
      </button>
      {error && (
        <p className="error" role="alert">
          {t(error)}
        </p>
      )}
    </div>
  );
}

export function SpotifyConnectionNotice() {
  const { t } = useLanguage();
  const [notice, setNotice] =
    useState<ReturnType<typeof spotifyConnectionNotice>>(null);
  useEffect(() => {
    const result = spotifyConnectionNotice(window.location.search);
    if (!result) return;
    queueMicrotask(() => setNotice(result));
    const url = new URL(window.location.href);
    url.searchParams.delete("spotify");
    url.searchParams.delete("spotify_error");
    window.history.replaceState(null, "", url);
  }, []);
  return notice ? (
    <p
      className={`${notice.error ? "error " : ""}bingo-message`}
      role={notice.error ? "alert" : "status"}
    >
      {t(notice.message)}
    </p>
  ) : null;
}

export function SpotifySetup() {
  const { t } = useLanguage();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState("MANUAL");
  const [device, setDevice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<Status>("/spotify/status", { signal: controller.signal })
      .then(setStatus)
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorMessage(err));
      });
    return () => controller.abort();
  }, []);
  async function run() {
    setBusy(true);
    setError("");
    try {
      await api("/spotify/disconnect", postJson());
      setStatus(await api<Status>("/spotify/status"));
      setMode("MANUAL");
      setDevice("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="bingo-stack">
      <h3>Spotify</h3>
      {error && (
        <p className="error" role="alert">
          {t(error)}
        </p>
      )}
      {!status ? (
        <p>{t("Loading…")}</p>
      ) : !status.configured ? (
        <p className="muted">
          {t("Spotify is not configured on this server.")}
        </p>
      ) : status.connected ? (
        <>
          <p>
            {t("Connected to Spotify")}: {status.displayName || "DJ"}
          </p>
          <button
            type="button"
            className="bingo-text-button"
            disabled={busy}
            onClick={() => void run()}
          >
            {t("Disconnect Spotify")}
          </button>
          <label>
            {t("Playback")}
            <select
              name="playbackMode"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="MANUAL">{t("Manual playback")}</option>
              <option value="SPOTIFY">{t("Control the DJ Spotify app")}</option>
            </select>
          </label>
          {mode === "SPOTIFY" && (
            <>
              <SpotifyDevices value={device} onChange={setDevice} />
              <input type="hidden" name="deviceId" value={device} />
            </>
          )}
        </>
      ) : (
        <a className="button secondary" href="/api/v1/spotify/authorize">
          {t("Connect Spotify")}
        </a>
      )}
    </div>
  );
}

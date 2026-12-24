"use client";

import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/helpers";
import {
  addPhotos,
  pendingPhotos,
  photoKey,
  type PhotoUpload,
} from "@/lib/photo-uploads";
import { useLanguage } from "./language";
import "./family-gallery.css";

type Photo = {
  id: number;
  fileName: string;
  uploadedBy: string;
  uploadedAt: string;
};

const icons = {
  previous: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  pause: "M8 5v14M16 5v14",
  play: "M6 4l13 8-13 8Z",
  expand: "M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5",
  close: "M5 5l14 14M19 5 5 19",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  add: "M12 5v14M5 12h14",
  photo: "M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M15 8h1",
};

function GalleryIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}

function PhotoControl({
  name,
  label,
  onClick,
}: {
  name: keyof typeof icons;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="photo-control"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <GalleryIcon name={name} />
    </button>
  );
}

function PhotoPreview({ file }: { file: File }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = ref.current;
    if (!image) return;
    const url = URL.createObjectURL(file);
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Local files use short-lived blob URLs and are identified by the adjacent filename.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} alt="" width={60} height={60} loading="lazy" />;
}

function UploadDialog({
  onUpload,
}: {
  onUpload: (photo: Photo, count: number) => void;
}) {
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<PhotoUpload[]>([]);
  const [busy, setBusy] = useState(false);
  const pending = pendingPhotos(items);
  const uploaded = items.filter((item) => item.status === "uploaded").length;
  const failed = items.some((item) => item.status === "failed");

  useEffect(() => {
    const url = new URL(window.location.href);
    let open = url.searchParams.get("upload") === "photo";
    try {
      open ||= sessionStorage.getItem("family-photo-upload") === "pending";
      sessionStorage.removeItem("family-photo-upload");
    } catch {
      // The QR link works directly when signed in, even with storage disabled.
    }
    if (open) {
      dialog.current?.showModal();
      url.searchParams.delete("upload");
      window.history.replaceState(window.history.state, "", url);
    }
  }, []);

  function update(file: File, status: PhotoUpload["status"], error?: string) {
    setItems((list) =>
      list.map((item) => (item.file === file ? { file, status, error } : item)),
    );
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !pending.length) return;
    setBusy(true);
    let successful = uploaded;
    // Each request has its own size limit and CSRF token.
    for (const { file } of pending) {
      update(file, "uploading");
      const body = new FormData();
      body.set("file", file);
      try {
        const photo = await api<Photo>("/photos", { method: "POST", body });
        successful += 1;
        onUpload(photo, successful);
        update(file, "uploaded");
      } catch (err) {
        const invalid =
          err instanceof ApiError && [400, 413].includes(err.status);
        update(
          file,
          invalid ? "invalid" : "failed",
          err instanceof ApiError && err.status === 413
            ? "The photo must be 10 MB or smaller."
            : errorMessage(err),
        );
      }
    }
    setBusy(false);
    if (successful === items.length) dialog.current?.close();
  }

  return (
    <>
      <button className="button" onClick={() => dialog.current?.showModal()}>
        <GalleryIcon name="add" /> {t("Add photos")}
      </button>
      <dialog
        ref={dialog}
        className="photo-upload"
        aria-labelledby="upload-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => setItems([])}
      >
        <form onSubmit={upload}>
          <h2 id="upload-title">{t("Add family photos")}</h2>
          <p>{t("Everyone with an account can see the photos.")}</p>
          <label className="photo-picker">
            <GalleryIcon name="photo" />
            <span>{t(items.length ? "Add more photos" : "Choose photos")}</span>
            <small>{t("JPEG, PNG, GIF · Up to 10 MB and 25 MP each")}</small>
            <input
              type="file"
              name="file"
              multiple
              accept="image/jpeg,image/png,image/gif"
              disabled={busy}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                setItems((list) => addPhotos(list, files));
                event.currentTarget.value = "";
              }}
            />
          </label>
          {items.length > 0 && (
            <>
              <p role="status" className="photo-progress">
                {t("{done} of {total} uploaded", {
                  done: uploaded,
                  total: items.length,
                })}
              </p>
              <ul className="photo-queue">
                {items.map(({ file, status, error }) => (
                  <li key={photoKey(file)}>
                    {status === "invalid" ? (
                      <GalleryIcon name="photo" />
                    ) : (
                      <PhotoPreview file={file} />
                    )}
                    <div>
                      <strong>{file.name}</strong>
                      {error && <small className="error">{t(error)}</small>}
                      {status === "uploading" && (
                        <small>{t("Uploading…")}</small>
                      )}
                      {status === "uploaded" && <small>{t("Uploaded")}</small>}
                    </div>
                    {status !== "uploaded" && (
                      <button
                        type="button"
                        className="photo-remove"
                        disabled={busy}
                        aria-label={t("Remove {filename}", {
                          filename: file.name,
                        })}
                        onClick={() =>
                          setItems((list) =>
                            list.filter((item) => item.file !== file),
                          )
                        }
                      >
                        <GalleryIcon name="close" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="photo-actions">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              {t(uploaded ? "Done" : "Cancel")}
            </button>
            <button className="button" disabled={busy || !pending.length}>
              {t(
                busy
                  ? "Uploading…"
                  : failed
                    ? "Retry uploads"
                    : pending.length === 1
                      ? "Upload photo"
                      : "Upload photos",
              )}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

function Slide({ photo }: { photo: Photo }) {
  const { t } = useLanguage();
  const [failed, setFailed] = useState(false);
  const [landscape, setLandscape] = useState(false);
  return (
    <div className="photo-frame">
      {failed ? (
        <p role="status">{t("Could not display this photo.")}</p>
      ) : (
        <Image
          fill
          unoptimized
          loading="eager"
          src={`/api/v1/photos/${photo.id}`}
          alt={photo.fileName}
          className={landscape ? "photo-landscape" : undefined}
          onLoad={({ currentTarget }) =>
            setLandscape(
              currentTarget.naturalWidth > currentTarget.naturalHeight,
            )
          }
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

export function FamilyGallery({ isAdmin }: { isAdmin: boolean }) {
  const { t, locale } = useLanguage();
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [paused, setPaused] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [error, setError] = useState("");
  const [uploadUrl, setUploadUrl] = useState("");
  const [notice, setNotice] = useState("");
  const revision = useRef(0);
  const confirmation = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<Photo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const viewer = useRef<HTMLDialogElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const count = photos?.length ?? 0;
  const index = Math.max(
    0,
    photos?.findIndex((item) => item.id === selected) ?? 0,
  );
  const current = photos?.[index];

  useEffect(() => {
    const dialog = viewer.current;
    if (!uploadUrl || !dialog) return;

    let timer: number;
    const showControls = () => {
      dialog.removeAttribute("data-idle");
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => dialog.setAttribute("data-idle", ""),
        3000,
      );
    };

    showControls();
    const events = ["pointermove", "pointerdown", "keydown", "focusin"];
    for (const event of events) dialog.addEventListener(event, showControls);
    return () => {
      window.clearTimeout(timer);
      for (const event of events)
        dialog.removeEventListener(event, showControls);
      dialog.removeAttribute("data-idle");
    };
  }, [uploadUrl]);

  useEffect(() => {
    function onFullscreenChange() {
      if (!document.fullscreenElement) viewer.current?.close();
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let fetching = false;
    async function refresh() {
      if (fetching || document.hidden) return;
      fetching = true;
      const version = revision.current;
      try {
        const list = await api<Photo[]>("/photos", {
          signal: controller.signal,
        });
        if (controller.signal.aborted || version !== revision.current) return;
        setPhotos((previous) =>
          previous?.length === list.length &&
          previous.every((photo, i) => photo.id === list[i].id)
            ? previous
            : list,
        );
        setError("");
      } catch (err) {
        if (!controller.signal.aborted) setError(errorMessage(err));
      } finally {
        fetching = false;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  useEffect(() => {
    if (paused || target || !photos || count < 2) return;
    const timer = setTimeout(
      () => setSelected(photos[(index + 1) % count].id),
      6000,
    );
    return () => clearTimeout(timer);
  }, [count, index, paused, photos, target]);

  function advance(direction: number) {
    if (photos && count)
      setSelected(photos[(index + direction + count) % count].id);
  }

  async function deletePhoto() {
    if (!isAdmin || !target || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await api<void>(`/photos/${target.id}`, { method: "DELETE" });
      setNotice("Photo deleted.");
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) {
        setDeleteError(errorMessage(err));
        return;
      }
      setNotice("This photo has already been removed.");
    } finally {
      setDeleting(false);
    }
    // Ignore any gallery refresh that started before this deletion completed.
    revision.current += 1;
    if (current?.id === target.id && photos)
      setSelected(count > 1 ? photos[(index + 1) % count].id : null);
    setPhotos(
      (items) => items?.filter((photo) => photo.id !== target.id) ?? [],
    );
    confirmation.current?.close();
  }

  function present() {
    setUploadUrl(new URL("/?upload=photo", window.location.origin).href);
    viewer.current?.showModal();
    // Mobile browsers without the Fullscreen API still get the viewport-sized dialog.
    void screen.current?.requestFullscreen?.().catch(() => {});
  }

  function closeViewer() {
    if (document.fullscreenElement === screen.current)
      void document.exitFullscreen();
    viewer.current?.close();
  }

  const slideshow = (
    <>
      {current ? (
        <Slide key={current.id} photo={current} />
      ) : (
        <div className="photo-frame">
          <h2>{t("Family photos")}</h2>
        </div>
      )}
      <div className="photo-toolbar">
        {current && (
          <span className="photo-credit">
            <strong>{current.uploadedBy}</strong>
            <time dateTime={current.uploadedAt}>
              {formatDate(current.uploadedAt, locale)}
            </time>
          </span>
        )}
        <div className="photo-controls">
          {count > 1 && (
            <>
              <PhotoControl
                name="previous"
                label={t("Previous photo")}
                onClick={() => advance(-1)}
              />
              <span>
                {index + 1} / {count}
              </span>
              <PhotoControl
                name="next"
                label={t("Next photo")}
                onClick={() => advance(1)}
              />
              <PhotoControl
                name={paused ? "play" : "pause"}
                label={t(paused ? "Play slideshow" : "Pause slideshow")}
                onClick={() => setPaused(!paused)}
              />
            </>
          )}
          {isAdmin && current && (
            <PhotoControl
              name="trash"
              label={t("Delete photo")}
              onClick={() => {
                setTarget(current);
                setDeleteError("");
                confirmation.current?.showModal();
              }}
            />
          )}
          <PhotoControl
            name={uploadUrl ? "close" : "expand"}
            label={t(uploadUrl ? "Exit full screen" : "View full screen")}
            onClick={uploadUrl ? closeViewer : present}
          />
        </div>
      </div>
      {isAdmin && (
        <dialog
          className="photo-upload photo-delete"
          ref={confirmation}
          aria-labelledby="delete-photo-title"
          onKeyDown={(event) => event.stopPropagation()}
          onCancel={(event) => {
            if (deleting) event.preventDefault();
          }}
          onClose={() => setTarget(null)}
        >
          <h2 id="delete-photo-title">{t("Delete this photo?")}</h2>
          {target && (
            <>
              <Image
                src={`/api/v1/photos/${target.id}`}
                width={420}
                height={240}
                unoptimized
                alt={target.fileName}
              />
              <p>
                <strong>{target.fileName}</strong> · {target.uploadedBy}
              </p>
            </>
          )}
          <p>{t("This permanently removes the photo for everyone.")}</p>
          {deleteError && (
            <p className="error" role="alert">
              {t(deleteError)}
            </p>
          )}
          <div className="photo-actions">
            <button
              type="button"
              className="button secondary"
              disabled={deleting}
              onClick={() => confirmation.current?.close()}
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              className="button"
              disabled={deleting}
              onClick={() => void deletePhoto()}
            >
              {t(deleting ? "Deleting…" : "Delete photo")}
            </button>
          </div>
        </dialog>
      )}
    </>
  );

  return (
    <section
      className="family-gallery"
      aria-label={t("Family photos")}
      aria-roledescription={t("Carousel")}
    >
      <div className="photo-heading">
        <div>
          <h2>{t("Family photos")}</h2>
          {photos?.length === 0 && (
            <p>{t("Share the first photo from a family gathering.")}</p>
          )}
          {notice && <p role="status">{t(notice)}</p>}
          {error && (
            <p role="alert" className="error">
              {t(error)}
            </p>
          )}
        </div>
        <div className="photo-actions">
          {photos?.length === 0 && (
            <button
              type="button"
              className="button secondary"
              onClick={present}
            >
              <GalleryIcon name="expand" /> {t("View full screen")}
            </button>
          )}
          <UploadDialog
            onUpload={(photo, uploadedCount) => {
              revision.current += 1;
              setPhotos((items) => [
                photo,
                ...(items ?? []).filter((item) => item.id !== photo.id),
              ]);
              setSelected(photo.id);
              setNotice(
                uploadedCount === 1
                  ? "Your photo is in the gallery."
                  : "Your photos are in the gallery.",
              );
            }}
          />
        </div>
      </div>
      {!uploadUrl && current && <div className="photo-stage">{slideshow}</div>}
      <dialog
        ref={viewer}
        className="photo-viewer"
        aria-label={t("Family photos")}
        onClose={(event) => {
          if (event.target === event.currentTarget) setUploadUrl("");
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") advance(-1);
          if (event.key === "ArrowRight") advance(1);
        }}
      >
        <div ref={screen} className="photo-stage">
          {uploadUrl && (
            <>
              {slideshow}
              <a
                className="photo-qr"
                href={uploadUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <QRCodeSVG
                  value={uploadUrl}
                  size={128}
                  marginSize={4}
                  level="M"
                />
                <span>{t("Be part of the party, upload your photo!")}</span>
              </a>
            </>
          )}
        </div>
      </dialog>
    </section>
  );
}

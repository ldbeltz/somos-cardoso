export type PhotoUpload = {
  file: File;
  status: "ready" | "invalid" | "uploading" | "uploaded" | "failed";
  error?: string;
};

export function photoKey(file: File) {
  return JSON.stringify([file.name, file.size, file.lastModified]);
}

export function addPhotos(current: PhotoUpload[], files: File[]) {
  const items = [...current];
  const seen = new Set(current.map(({ file }) => photoKey(file)));
  for (const file of files) {
    const key = photoKey(file);
    if (seen.has(key)) continue;
    seen.add(key);

    if (!["image/jpeg", "image/png", "image/gif"].includes(file.type)) {
      items.push({
        file,
        status: "invalid",
        error: "Choose a valid JPEG, PNG or GIF image.",
      });
    } else if (file.size > 10 * 1024 * 1024) {
      items.push({
        file,
        status: "invalid",
        error: "The photo must be 10 MB or smaller.",
      });
    } else {
      items.push({ file, status: "ready" });
    }
  }
  return items;
}

export function pendingPhotos(items: PhotoUpload[]) {
  return items.filter(
    ({ status }) => status === "ready" || status === "failed",
  );
}

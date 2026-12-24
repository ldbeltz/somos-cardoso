import test from "node:test";
import assert from "node:assert/strict";
import { addPhotos, pendingPhotos } from "../lib/photo-uploads.ts";

function photo(name, type = "image/jpeg") {
  return new File(["photo"], name, { type, lastModified: 100 });
}

test("combines picker selections, skipping duplicates and keeping per-file errors", () => {
  const first = photo("one.jpg");
  const second = photo("two.png", "image/png");
  const unsupported = photo("notes.txt", "text/plain");
  const large = new File([new Uint8Array(10 * 1024 * 1024 + 1)], "large.jpg", {
    type: "image/jpeg",
  });
  const initial = addPhotos([], [first, unsupported]);
  const batch = addPhotos(initial, [photo("one.jpg"), large, second]);
  assert.deepEqual(
    batch.map((item) => item.status),
    ["ready", "invalid", "invalid", "ready"],
  );
  assert.match(batch[1].error, /JPEG/);
  assert.match(batch[2].error, /10 MB/);
  assert.deepEqual(
    pendingPhotos(batch).map((item) => item.file),
    [first, second],
  );
});

test("retry includes failed photos and new selections without resending successful photos", () => {
  const items = addPhotos([], [photo("one.jpg"), photo("two.jpg")]);
  items[0].status = "uploaded";
  items[1].status = "failed";
  const retry = addPhotos(items, [
    photo("one.jpg"),
    photo("three.gif", "image/gif"),
  ]);
  assert.deepEqual(
    pendingPhotos(retry).map(({ file }) => file.name),
    ["two.jpg", "three.gif"],
  );
});

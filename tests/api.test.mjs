import test from "node:test";
import assert from "node:assert/strict";
import { api, ApiError } from "../lib/api.ts";
const originalFetch = globalThis.fetch;
test("photo uploads keep the browser's multipart boundary and include CSRF", async () => {
  const form = new FormData();
  form.append("file", new Blob(["image"], { type: "image/png" }), "family.png");
  globalThis.fetch = async (url, init) => {
    if (url.endsWith("/csrf"))
      return Response.json({
        token: "upload-token",
        headerName: "X-CSRF-TOKEN",
      });
    assert.equal(url, "/api/v1/photos");
    assert.equal(init.headers.get("X-CSRF-TOKEN"), "upload-token");
    assert.equal(init.credentials, "include");
    const request = new Request("http://localhost" + url, init);
    assert.match(
      request.headers.get("content-type"),
      /^multipart\/form-data; boundary=/,
    );
    assert.equal((await request.formData()).get("file").name, "family.png");
    return Response.json({ id: 1 }, { status: 201 });
  };
  assert.deepEqual(await api("/photos", { method: "POST", body: form }), {
    id: 1,
  });
});
test.afterEach(() => {
  globalThis.fetch = originalFetch;
});
test("each mutation fetches a fresh CSRF token and includes session cookies", async () => {
  let counter = 0;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("csrf"))
      return Response.json({
        token: `token-${++counter}`,
        headerName: "X-CSRF-TOKEN",
      });
    return Response.json({ ok: true });
  };
  await api("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "x@y.test" }),
  });
  await api("/auth/logout", { method: "POST" });
  assert.equal(calls.length, 4);
  assert.equal(calls[1].init.headers.get("X-CSRF-TOKEN"), "token-1");
  assert.equal(calls[3].init.headers.get("X-CSRF-TOKEN"), "token-2");
  assert.equal(calls[1].init.credentials, "include");
  assert.equal(calls[1].init.cache, "no-store");
});
test("failed CSRF fetch prevents mutation", async () => {
  let count = 0;
  globalThis.fetch = async () => {
    count++;
    return new Response("", { status: 503 });
  };
  await assert.rejects(
    () => api("/secret-santas", { method: "POST" }),
    /secure your request/,
  );
  assert.equal(count, 1);
});
test("reports backend errors with HTTP status", async () => {
  globalThis.fetch = async () =>
    Response.json({ message: "Please sign in" }, { status: 401 });
  await assert.rejects(
    () => api("/auth/me"),
    (e) =>
      e instanceof ApiError &&
      e.status === 401 &&
      e.message === "Please sign in",
  );
});
test("supports empty success responses", async () => {
  globalThis.fetch = async () => new Response(null, { status: 204 });
  assert.equal(await api("/empty"), undefined);
});

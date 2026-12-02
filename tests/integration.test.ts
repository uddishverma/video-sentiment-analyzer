import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.SQLITE_PATH = join(
  mkdtempSync(join(tmpdir(), "portfolio-test-")),
  "test.db",
);
process.env.AUTH_MODE = "local";
process.env.ALLOW_LOCAL_AUTH = "true";
delete process.env.DATABASE_URL;
const { app } = await import("../src/lib/server");
async function request(
  path: string,
  cookie = "",
  body?: unknown,
  method?: string,
) {
  return app.request("http://localhost/api" + path, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
    },
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
}
async function account() {
  const response = await request("/auth", "", {
    email: crypto.randomUUID() + "@test.example",
    password: "a secure test password",
    register: true,
  });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie")!.split(";")[0];
}
test("anonymous access is denied and sessions are revoked", async () => {
  assert.equal((await request("/analyses")).status, 401);
  const cookie = await account();
  assert.equal((await request("/analyses", cookie)).status, 200);
  await request("/logout", cookie, {});
  assert.equal((await request("/analyses", cookie)).status, 401);
});
test("usage counters are atomic and bounded", async () => {
  const { reserve, get } = await import("../src/lib/db");
  const id = "test-quota:" + crypto.randomUUID();
  const results = await Promise.all(
    Array.from({ length: 30 }, () => reserve(id, "test", 7)),
  );
  assert.equal(results.filter(Boolean).length, 7);
  assert.equal((await get(id))?.payload, "7");
});

test("analysis lifecycle persists results and isolates tenants", async () => {
  const a = await account(),
    b = await account();
  const form = new FormData();
  form.set("title", "Integration test");
  form.set("transcript", "I love this excellent product");
  const response = await request("/analyses", a, form);
  assert.equal(response.status, 201);
  const item = await response.json();
  assert.equal(item.result.source, "demo");
  assert.equal(item.result.audio, null);
  const own = await (await request("/analyses", a)).json();
  assert.equal(own.items.length, 1);
  assert.equal((await (await request("/analyses", b)).json()).items.length, 0);
  assert.equal(
    (await request("/analyses/" + item.id, b, undefined, "DELETE")).status,
    404,
  );
  assert.equal(
    (await request("/analyses/" + item.id, a, undefined, "DELETE")).status,
    200,
  );
  assert.equal((await (await request("/analyses", a)).json()).items.length, 0);
});
test("demo refuses to pretend uploaded video was analyzed", async () => {
  const form = new FormData();
  form.set("title", "No transcript");
  form.set("video", new File(["not video"], "test.mp4", { type: "video/mp4" }));
  assert.equal((await request("/analyses", await account(), form)).status, 400);
});

import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "./route";

function call(body: unknown, cookie?: string) {
  const headers = new Headers({ "content-type": "application/json" });
  if (cookie) headers.set("cookie", `admin_session=${cookie}`);
  return POST(new NextRequest("http://localhost/api/admin/duplicate-preview", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }));
}

test("duplicate-preview rejects unauthenticated writes before reading a preview", async () => {
  const original = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "founder-secret";
  try {
    const missing = await call({ slug: "manou-locs-braids-0788om" });
    const wrong = await call({ slug: "manou-locs-braids-0788om" }, "not-the-password");
    for (const response of [missing, wrong]) {
      assert.equal(response.status, 401);
      const body = await response.json() as { error?: string };
      assert.equal(body.error, "Unauthorized");
    }
  } finally {
    if (original === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = original;
  }
});

test("duplicate-preview fails closed when the founder secret is missing", async () => {
  const original = process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD;
  try {
    const response = await call({ slug: "manou-locs-braids-0788om" }, "anything");
    assert.equal(response.status, 401);
  } finally {
    if (original === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = original;
  }
});

test("duplicate-preview requires a slug after the founder is authenticated", async () => {
  const original = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "founder-secret";
  try {
    const response = await call({ slug: "  " }, "founder-secret");
    assert.equal(response.status, 400);
    const body = await response.json() as { error?: string };
    assert.equal(body.error, "slug required");
  } finally {
    if (original === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = original;
  }
});

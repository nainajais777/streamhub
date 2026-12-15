import { describe, it, expect } from "vitest";

const BASE = "http://localhost:4000";

// Dev-only test accounts (local database)
async function signIn(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ email, password }),
  });
  if (res.status !== 200) {
    throw new Error(`sign-in failed for ${email}: ${res.status} ${await res.text()}`);
  }
  return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

describe("admin access control", () => {
  it("health check works", async () => {
    const res = await fetch(`${BASE}/health`);
    expect(res.status).toBe(200);
  });

  it("rejects unauthenticated requests with 401", async () => {
    const res = await fetch(`${BASE}/api/admin/reports`);
    expect(res.status).toBe(401);
  });

  it("rejects a normal user with 403", async () => {
    const cookie = await signIn("marcus@test.com", "testpass123");
    const res = await fetch(`${BASE}/api/admin/reports`, { headers: { Cookie: cookie } });
    expect(res.status).toBe(403);
  });

  it("lets an admin list reports", async () => {
    const cookie = await signIn("newviewer@test.com", "testpass123");
    const res = await fetch(`${BASE}/api/admin/reports`, { headers: { Cookie: cookie } });
    expect(res.status).toBe(200);
    expect(Array.isArray(await res.json())).toBe(true);
  });
});
describe("categories", () => {
  it("lists categories publicly without login", async () => {
    const res = await fetch(`${BASE}/api/categories`);
    expect(res.status).toBe(200);
    expect(Array.isArray(await res.json())).toBe(true);
  });
});
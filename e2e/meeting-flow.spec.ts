import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

/**
 * BUILD_PROMPT Phase 3: create, share and join.
 * A host creates a meeting, the share page shows a QR code and link, and a guest
 * in a separate browser context joins with that link.
 */
test("host creates and shares a meeting; a guest joins with the link", async ({ browser, baseURL }) => {
  // The first test compiles every page in the dev server, which can take over a minute.
  test.setTimeout(150_000);
  const hostId = randomUUID();
  const host = await browser.newContext();
  await host.addCookies([{ name: "e2e_host", value: hostId, url: baseURL! }]);
  const page = await host.newPage();

  // Create
  await page.goto("/host/new");
  await page.getByLabel("Title").fill("Budget review");
  await page.getByRole("radio", { name: /Same room/ }).check();
  await page.getByRole("button", { name: "Add term" }).click();
  await page.getByLabel("Term 1", { exact: true }).fill("محکمہ تعلیم");
  await page.getByLabel("Translation 1", { exact: true }).fill("Education Department");
  await page.getByRole("switch", { name: /Save transcript/ }).check();
  await page.getByRole("button", { name: "Create meeting" }).click();

  // Share
  await expect(page).toHaveURL(/\/host\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Budget review" })).toBeVisible();
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  await expect(page.getByText("1 glossary terms")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Glossary" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Transcript" })).toBeVisible();
  await expect(page.getByText("0 lines · 0 flagged")).toBeVisible();
  const link = (await page.getByTestId("join-link").textContent())!.trim();
  expect(link).toMatch(/\/session\/[23456789A-HJKMNP-Z]{10}$/);
  await expect(page.getByRole("link", { name: "Start meeting" })).toHaveAttribute("href", new URL(link).pathname);

  // The host's list shows it
  await page.goto("/host");
  await expect(page.getByRole("link", { name: /Budget review/ })).toBeVisible();

  // Join as a guest (no host cookie)
  const guest = await browser.newContext();
  const g = await guest.newPage();
  await g.goto(new URL(link).pathname);
  await expect(g.getByRole("heading", { name: "Budget review" })).toBeVisible();
  await expect(g.getByText("The host saves a written transcript of this meeting.")).toBeVisible();

  const join = g.getByRole("button", { name: "Join", exact: true });
  await g.getByLabel("Your name").fill("Ayesha");
  await g.getByLabel("Your language").selectOption("ur");
  await expect(g.getByLabel("Your language").locator("option")).toHaveCount(2); // Punjabi off
  await g.getByLabel(/I understand that my speech/).check();
  await expect(join).toBeDisabled(); // room mode: earphones not confirmed yet
  await g.getByLabel("I am wearing earphones.").check();
  await expect(join).toBeEnabled();

  const [tokenResponse] = await Promise.all([
    g.waitForResponse((r) => r.url().endsWith("/api/token") && r.request().method() === "POST"),
    join.click(),
  ]);
  expect(tokenResponse.status()).toBe(200);
  const body = await tokenResponse.json();
  expect(body.meeting.title).toBe("Budget review");
  expect(body.isHost).toBe(false);
  expect(body.token.split(".")).toHaveLength(3);

  const cookie = (await guest.cookies()).find((c) => c.name === "lt_guest");
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");

  // The join form is replaced by the meeting. The test LiveKit server does not
  // exist, so the room either shows or reports the failed connection.
  await expect(g.getByRole("button", { name: /^Join/ })).toHaveCount(0, { timeout: 15_000 });
  await expect(g.getByText(/Could not connect|Waiting for others|Connection lost/)).toBeVisible({ timeout: 20_000 });

  await host.close();
  await guest.close();
});

test("guests cannot open host pages", async ({ page }) => {
  await page.goto("/host");
  await expect(page).toHaveURL(/\/login\?next=%2Fhost$/);
  await page.goto("/host/new");
  await expect(page).toHaveURL(/\/login\?next=%2Fhost%2Fnew$/);
});

test("an unknown code shows a clear message", async ({ page }) => {
  await page.goto("/session/ZZZZZZZZZZ");
  await expect(page.getByRole("heading", { name: "Meeting not found" })).toBeVisible();
});

test("the local trial sign-in leads to the host's meetings", async ({ page }) => {
  await page.goto("/host/new");
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("button", { name: "Continue as test host" }).click();
  await expect(page).toHaveURL(/\/host\/new$/);
  await expect(page.getByRole("heading", { name: "New meeting" })).toBeVisible();
});

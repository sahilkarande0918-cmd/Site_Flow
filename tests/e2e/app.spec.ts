import { devices, expect, test } from "@playwright/test";
import { BASE, isClosed, login, noOverflow, openDrawing, type Role, said, switchTo } from "./helpers";

const ROLES: Role[] = ["pm", "architect", "structural", "mep", "contractor"];
const DESIGN = ["/overview", "/drawings", "/workflow", "/reviews", "/transmittals", "/queries", "/meetings", "/reports", "/notifications"];
const SETTINGS = ["general", "members", "workflow", "reminders", "risk", "baseline", "health", "audit"];
const PAGES: Record<Role, string[]> = {
  pm: [
    ...DESIGN,
    "/drawings/import",
    "/drawings/upload",
    "/workflow?tab=graph",
    "/workflow?tab=bottlenecks",
    "/impact",
    "/automation",
    "/automation?tab=email",
    "/notifications?tab=settings",
    ...SETTINGS.map((t) => `/settings?tab=${t}`),
  ],
  architect: [...DESIGN, "/impact"],
  structural: DESIGN,
  mep: DESIGN,
  contractor: ["/overview", "/drawings", "/transmittals", "/queries", "/meetings", "/reports", "/notifications"],
};
const DEVICES = [
  ["desktop", { width: 1440, height: 900 }],
  ["tablet", { width: 820, height: 1180 }],
  ["phone", { width: 360, height: 740 }],
] as const;

for (const [device, viewport] of DEVICES)
  test(`every screen of every role fits a ${device} and has no console error`, async ({ browser }) => {
    test.setTimeout(240_000);
    const ctx = await browser.newContext({ viewport, hasTouch: device !== "desktop", baseURL: BASE });
    const page = await ctx.newPage();
    const problems: string[] = [];
    page.on("console", (m) => m.type() === "error" && problems.push(`${page.url()}: ${m.text()}`));
    page.on("pageerror", (e) => problems.push(`${page.url()}: ${e.message}`));
    for (const path of ["/", "/login"]) {
      await page.goto(path);
      await noOverflow(page);
    }
    await login(page, "pm");
    for (const role of ROLES) {
      if (role !== "pm") await switchTo(page, role);
      for (const path of PAGES[role]) {
        const r = await page.goto(path);
        expect(r!.status(), `${role} ${path}`).toBe(200);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect(over, `${role} ${path} overflows sideways`).toBeLessThanOrEqual(0);
      }
    }
    expect(problems).toEqual([]);
    await ctx.close();
  });

test("switching changes identity on the server, not only on screen", async ({ page }) => {
  await login(page, "pm");
  const nav = page.getByRole("navigation", { name: "Main" }).first();
  await expect(nav).toContainText("Reviews");
  await switchTo(page, "contractor");
  for (const path of ["/settings", "/reviews", "/automation", "/workflow"]) await isClosed(page, path);
  await expect(nav).not.toContainText("Reviews");
  const res = await page.request.post("/api/items", {
    headers: { origin: BASE },
    data: { template: "mep", title: "Not allowed", discipline: "MEP" },
  });
  expect(res.status()).toBe(403);
});

test("an altered session is refused", async ({ page, context }) => {
  await login(page, "contractor");
  const c = (await context.cookies()).find((x) => x.name === "sf_session")!;
  expect(c).toMatchObject({ httpOnly: true, sameSite: "Lax" });
  const [body, sig] = c.value.split(".");
  const s = JSON.parse(Buffer.from(body!, "base64url").toString()) as Record<string, unknown>;
  const forged = Buffer.from(JSON.stringify({ ...s, e: 99999999999 })).toString("base64url");
  await context.addCookies([{ ...c, value: `${forged}.${sig}` }]);
  await page.goto("/overview");
  await expect(page).toHaveURL(/\/login/);
});

test("requests from another site are refused", async ({ page }) => {
  await login(page, "pm");
  for (const headers of [{ origin: "https://evil.example" }, undefined]) {
    expect((await page.request.post("/api/session", { headers, data: { role: "pm" } })).status()).toBe(403);
    expect((await page.request.patch("/api/settings", { headers, data: {} })).status()).toBe(403);
  }
});

test("pages carry security headers and stored files cannot run scripts", async ({ page }) => {
  const h = (await page.goto("/"))!.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-powered-by"]).toBeUndefined();
  await login(page, "pm");
  await openDrawing(page, "SKY-T1-L03-STR-0011");
  const rev = /\/api\/revisions\/([0-9a-f-]{36})\/file/.exec(await page.content())![1];
  const file = (await page.request.get(`/api/revisions/${rev}/file`)).headers();
  expect(file["content-type"]).toBe("application/pdf");
  expect(file["content-security-policy"]).toContain("sandbox");
  expect(file["cache-control"]).toContain("no-store");
});

test("two visitors have separate copies of the project", async ({ browser }) => {
  const open = async () => (await browser.newContext({ baseURL: BASE })).newPage();
  const [p, q] = [await open(), await open()];
  await login(p, "pm");
  await login(q, "pm");
  const id = await openDrawing(p, "SKY-T1-L02-STR-0018");
  await isClosed(q, `/drawings/${id}`);
  expect((await q.request.patch(`/api/items/${id}`, { headers: { origin: BASE }, data: { version: 1, title: "Not mine" } })).status()).toBe(404);
  await p.getByRole("button", { name: "Put on hold" }).click();
  await p.getByRole("dialog").getByLabel("Reason").fill("Only in my copy");
  await p.getByRole("dialog").getByRole("button", { name: "Put on hold" }).click();
  await said(p, "Resume when ready");
  await openDrawing(q, "SKY-T1-L02-STR-0018");
  await said(q, "Upload the drawing and submit for review");

  // Logging out and in again keeps the copy. Starting again replaces it, and only it.
  await p.getByRole("button", { name: /Account menu$/ }).click();
  await p.getByRole("menuitem", { name: "Log out" }).click();
  await expect(p).toHaveURL(BASE + "/");
  await login(p, "pm");
  await p.goto(`/drawings/${id}`);
  await said(p, "Resume when ready");
  await p.getByRole("button", { name: /Account menu$/ }).click();
  await p.getByRole("menuitem", { name: "Start the demo again" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Start again" }).click();
  await p.waitForURL("**/overview");
  await isClosed(p, `/drawings/${id}`);
  await openDrawing(q, "SKY-T1-L02-STR-0018");
});

test("an installation outside demo mode stays closed", async ({ request, page }) => {
  const base = "http://localhost:3101";
  const enter = await request.post(`${base}/api/session`, { headers: { origin: base }, data: { role: "pm" } });
  expect(enter.status()).toBe(403);
  expect((await request.get(`${base}/api/search?q=sky`)).status()).toBe(401);
  await page.goto(`${base}/overview`);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Sign-in is not set up yet" })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  await page.goto(`${base}/`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("register: search, filters in the address, saved view, bulk change, export", async ({ page }) => {
  await login(page, "pm");
  await page.goto("/drawings");
  await page.getByLabel("Search the register").fill("lighting");
  await expect(page).toHaveURL(/q=lighting/);
  await said(page, "1 to 10 of 10");
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel(/^Tower/).selectOption("T1");
  await expect(page).toHaveURL(/tower=T1/);
  await page.reload();
  await expect(page.getByLabel("Search the register")).toHaveValue("lighting");
  await said(page, "1 to 5 of 5");
  await page.getByRole("button", { name: "Views" }).click();
  await page.getByRole("menuitem", { name: "Save these filters" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Tower 1 lighting");
  await page.getByRole("dialog").getByRole("button", { name: "Save view" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goto("/drawings");
  await page.getByRole("button", { name: "Views" }).click();
  await page.getByRole("menuitem", { name: /Tower 1 lighting/ }).click();
  await expect(page).toHaveURL(/tower=T1/);
  await said(page, "1 to 5 of 5");
  await page.getByLabel("Select all on this page").check();
  await said(page, "5 selected");
  await page.getByRole("button", { name: "Deadline", exact: true }).click();
  await page.getByRole("dialog").getByLabel("New deadline").fill("2099-03-01");
  await page.getByRole("dialog").getByRole("button", { name: "Apply" }).click();
  await said(page, /updated/);
  await page.getByRole("button", { name: "Export" }).click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Excel" }).click()]);
  expect(file.suggestedFilename()).toContain("register");
});

test("Excel import from file to drafts, then the drawing files are matched by name", async ({ page }) => {
  await login(page, "pm");
  await page.goto("/drawings/import");
  const input = page.locator('input[type="file"]');
  await input.setInputFiles({ name: "old.xls", mimeType: "application/vnd.ms-excel", buffer: Buffer.from("x") });
  await said(page, /Choose an \.xlsx or \.csv file/);
  const csv = [
    "Client register",
    "Drg No,Description,Trade,Rev,Responsible,Target",
    "CL/STR/900,Roof slab,Structural,R1,Vikram Patil,15/01/2099",
    "CL/STR/900,Roof slab again,Structural,,,",
    "CL/EL/901,Roof lighting,Electrical,X,,",
  ].join("\n");
  await input.setInputFiles({ name: "client.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByLabel("Drawing number (required)")).toHaveValue("0");
  await page.getByRole("button", { name: "Check rows" }).click();
  await said(page, "1 row can be imported");
  await said(page, /is repeated, first seen in row 1/);
  await said(page, /Revision "X" is not valid/);
  await page.getByRole("button", { name: "Import 1 drawing" }).click();
  await said(page, "1 drawing added to the register");

  await page.goto("/drawings/upload");
  const [item] = (await (await page.request.get("/api/items?q=CL/STR/900")).json()) as { id: string }[];
  const pdf = await (await page.request.get(`/api/demo/sample?item=${item!.id}`)).body();
  await page.locator('input[type="file"]').first().setInputFiles([
    { name: "CL_STR_900 Rev 1.pdf", mimeType: "application/pdf", buffer: pdf },
    { name: "holiday.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 nothing here") },
  ]);
  await expect(page.getByLabel("Number agrees")).toBeChecked();
  await page.getByRole("button", { name: "Attach 1 file" }).click();
  await said(page, "1 drawing attached");
  await openDrawing(page, "CL/STR/900");
  await page.getByText("File details").click();
  await said(page, /SHA-256 [0-9a-f]{64}/);
});

test("search by keyboard, notifications and the assistant", async ({ page }) => {
  await login(page, "pm");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: /Search drawings/ }).fill("STR-0018");
  await expect(page.getByRole("option").first()).toContainText("SKY-T1-L02-STR-0018");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /second floor slab/ })).toBeVisible();
  await page.getByRole("button", { name: /^Notifications, \d+ unread/ }).click();
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Ask SiteFlow" }).click();
  await page.getByLabel("Your question").fill("What is blocking the second-floor electrical work?");
  await page.keyboard.press("Enter");
  const chat = page.getByRole("dialog");
  await expect(chat.getByText("From project data")).toBeVisible();
  await chat.getByRole("link", { name: "SKY-T1-L02-STR-0018" }).first().click();
  await expect(page).toHaveURL(/\/drawings\//);
});

test("an unknown QR code says so and shows nothing", async ({ page }) => {
  for (const token of ["0".repeat(32), "not-a-code"]) {
    await page.goto(`/verify/${token}`);
    await said(page, "Not recognised");
  }
});

test("the explainer video on the front page plays, with subtitles", async ({ page }) => {
  await page.goto("/");
  const video = page.locator("video");
  await video.scrollIntoViewIfNeeded();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => (v.readyState >= 1 ? Math.round(v.duration) : 0)), { timeout: 20_000 })
    .toBeGreaterThan(100);
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    await v.play();
  });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.5);
  const subs = await page.request.get("/video/siteflow-explainer.hi.vtt");
  expect(subs.ok()).toBe(true);
  expect(await subs.text()).toContain("SiteFlow mein jawab saamne hota hai.");
});

test("the contact form saves a message", async ({ page }) => {
  await page.goto("/#contact");
  await page.getByLabel("Name").fill("Test Person");
  await page.getByLabel("Email").fill("test@company.test");
  await page.getByLabel("Message").fill("We handle about 300 drawings and lose track of approvals.");
  await page.getByRole("button", { name: "Send message" }).click();
  await said(page, /Your message has been saved/);
});

test("the scheduler endpoint needs its secret", async ({ request }) => {
  expect((await request.post("/api/cron")).status()).toBe(401);
  expect((await request.post("/api/cron", { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);
  const ok = await request.post("/api/cron", { headers: { authorization: "Bearer e2e-cron-secret" } });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toHaveProperty("done");
});

test("settings are saved, audited and used", async ({ page }) => {
  await login(page, "pm");
  await page.goto("/settings?tab=workflow");
  await page.getByLabel("PM sign-off before issue").nth(1).check();
  await page.getByRole("button", { name: "Save" }).first().click();
  await said(page, "Settings saved");
  await page.goto("/settings?tab=baseline");
  await page.getByLabel("Where do these figures come from?").fill("Excel register, third quarter");
  await page.getByLabel("Minutes one follow-up takes").fill("6");
  await page.getByRole("button", { name: "Save" }).click();
  await said(page, "Settings saved");
  await page.goto("/impact");
  await said(page, /automatic reminders x 6 min/);
  await page.goto("/settings?tab=audit");
  await said(page, "Changed project settings");
});

test.describe("phone", () => {
  const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
  void _browser;
  test.use(pixel);
  test("bottom navigation reaches every area", async ({ page }) => {
    await login(page, "pm");
    const nav = page.getByRole("navigation", { name: "Main" }).last();
    await nav.getByRole("link", { name: "Drawings" }).click();
    await expect(page.getByRole("heading", { name: "Drawing register" })).toBeVisible();
    await nav.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Meetings" }).click();
    await expect(page.getByRole("heading", { name: "Coordination meetings" })).toBeVisible();
  });
});

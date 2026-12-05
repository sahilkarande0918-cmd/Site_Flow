import { devices, expect, test } from "@playwright/test";
import { BASE, login, noOverflow, openDrawing, said, switchTo, uploadSample } from "./helpers";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

// The client demonstration from docs/DEMO_GUIDE.md, run through the real screens. Nothing is mocked.
test("a drawing travels from creation to site, comes back with a problem, and is revised", async ({ page, browser }) => {
  test.setTimeout(process.env.E2E_URL ? 900_000 : 240_000);
  const title = "Clubhouse ground floor plan";

  await test.step("the front page leads to the login choice", async () => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Know who has every drawing");
    await page.getByRole("banner").getByRole("link", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await login(page, "pm");
  });

  await test.step("1. PM sees the bottleneck and follows up", async () => {
    await expect(page.getByRole("heading", { name: "Skyline Residences" })).toBeVisible();
    await page
      .getByRole("link", { name: /SKY-T1-L02-STR-0018 is overdue by 4 days and blocks 1 structural and 4 MEP drawings/ })
      .click();
    await said(page, "5 other drawings");
    await page.getByRole("button", { name: "Follow up" }).click();
    const d = page.getByRole("dialog");
    await expect(d.getByLabel("Message")).toHaveValue(/Vikram[\s\S]*SKY-T1-L02-STR-0018[\s\S]*9 days/);
    await d.getByRole("button", { name: "Send" }).click();
    await said(page, "Follow-up sent");
  });

  await test.step("2. PM creates the plan with a structural drawing that follows it", async () => {
    await page.goto("/drawings?new=1");
    const d = page.getByRole("dialog");
    await d.getByLabel("Title", { exact: true }).first().fill(title);
    await d.getByLabel("Tower or building").fill("CH");
    await d.getByLabel("Floor or zone").fill("L00");
    await d.getByRole("checkbox", { name: "Structural drawing" }).check();
    await d.getByPlaceholder("Title, or leave empty").fill("Clubhouse slab layout");
    await d.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await said(page, "Acknowledge receipt");
  });

  await test.step("Architect acknowledges, uploads and shares", async () => {
    await switchTo(page, "architect");
    await openDrawing(page, title);
    await page.getByRole("button", { name: "Acknowledge" }).click();
    await said(page, "Receipt acknowledged");
    await uploadSample(page, "R0", "First plan");
    await page.getByRole("button", { name: "Share" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel(/Vikram Patil/).check();
    await d.getByRole("button", { name: "Share" }).click();
    await expect(d).toBeHidden();
  });

  await test.step("Structural confirms the reference and submits the slab", async () => {
    await switchTo(page, "structural");
    await openDrawing(page, title);
    await page.getByRole("button", { name: "Acknowledge" }).click();
    await said(page, "Receipt acknowledged");
    await openDrawing(page, "Clubhouse slab");
    await page.getByRole("button", { name: "Acknowledge" }).click();
    await said(page, "Start work");
    await uploadSample(page, "R0", "First slab layout");
    await page.getByRole("button", { name: "Submit for review" }).click();
    await said(page, "Submitted for review");
  });

  await test.step("3. Architect marks the sheet and asks for a correction", async () => {
    await switchTo(page, "architect");
    const id = await openDrawing(page, "Clubhouse slab");
    await page.goto(`/drawings/${id}/review`);
    const sheet = page.getByRole("img", { name: "Page 1" });
    await expect(page.getByRole("status", { name: "Opening the drawing" })).toBeHidden();
    // A slow connection: the second comment is started while the first is still being saved, and must not be lost.
    await page.route("**/comments", async (r) => {
      await new Promise((f) => setTimeout(f, 1500));
      await r.continue();
    });
    await page.getByRole("button", { name: "Pin a comment" }).click();
    await sheet.click({ position: { x: 220, y: 260 } });
    await page.getByLabel("New comment").fill("Beam depth conflicts with the corridor ceiling");
    await page.getByRole("button", { name: "Add comment" }).click();
    await expect(page.getByRole("button", { name: "Comment 1", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Draw a box" }).click();
    const b = (await sheet.boundingBox())!;
    await page.mouse.move(b.x + 300, b.y + 200);
    await page.mouse.down();
    await page.mouse.move(b.x + 420, b.y + 280, { steps: 5 });
    await page.mouse.up();
    await page.getByLabel("New comment").fill("Show the opening size here");
    await page.getByRole("button", { name: "Add comment" }).click();
    await expect(page.getByRole("button", { name: "Comment 2", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Request correction" }).click();
    await page.getByRole("dialog").getByLabel("What needs correcting?").fill("Please correct both points");
    await page.getByRole("dialog").getByRole("button", { name: "Request correction" }).click();
    await said(page, "Correction requested");
  });

  await test.step("Structural corrects and resubmits", async () => {
    await switchTo(page, "structural");
    await openDrawing(page, "Clubhouse slab");
    await said(page, "Correct and resubmit");
    await uploadSample(page, "R1", "Beam depth reduced, opening shown");
    await page.getByRole("button", { name: "Submit for review" }).click();
    await said(page, "Submitted for review");
  });

  await test.step("4. Architect compares and approves, the revision locks", async () => {
    await switchTo(page, "architect");
    const id = await openDrawing(page, "Clubhouse slab");
    await page.goto(`/drawings/${id}/compare`);
    await page.getByRole("button", { name: "Highlight differences" }).click();
    await said(page, "Visual aid only.");
    await expect(page.getByRole("img", { name: "Differences between the two revisions" })).toBeVisible();
    await page.goto(`/drawings/${id}/review`);
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    const d = page.getByRole("dialog");
    for (const c of await d.getByRole("checkbox").all()) await c.check();
    await d.getByRole("button", { name: "Approve" }).click();
    await said(page, /This revision is final/);
    await expect(page.getByLabel("New comment")).toBeHidden();
  });

  await test.step("PM issues it to the contractor", async () => {
    await switchTo(page, "pm");
    await page.goto("/transmittals?new=1");
    const d = page.getByRole("dialog");
    await d.getByRole("checkbox", { name: /Clubhouse slab layout/ }).check();
    await d.getByRole("button", { name: "Issue 1 drawing" }).click();
    await page.waitForURL(/\/transmittals\/[0-9a-f-]{36}$/);
    await said(page, "Not confirmed yet");
  });
  const issued = await page.getByRole("heading", { level: 1 }).innerText();

  // The contractor works on a phone, in the same workspace.
  const phone = await browser.newContext({
    ...devices["Pixel 7"],
    storageState: await page.context().storageState(),
    baseURL: BASE,
  });
  const site = await phone.newPage();
  await test.step("Contractor acknowledges and opens the stamped drawing on a phone", async () => {
    await site.goto("/overview");
    await switchTo(site, "contractor");
    await noOverflow(site);
    await site.getByRole("listitem").filter({ hasText: issued }).getByRole("button", { name: "Acknowledge" }).click();
    await said(site, "Receipt acknowledged");
    const id = await openDrawing(site, "Clubhouse slab");
    await noOverflow(site);
    await said(site, "Current, controlled");
    await expect(site.getByText("Beam depth conflicts")).toBeHidden();
    await site.goto(`/drawings/${id}/view`);
    await expect(site.getByRole("status", { name: "Opening the drawing" })).toBeHidden({ timeout: 20_000 });
    await noOverflow(site);
    await site.goto(`/drawings/${id}`);
    await site.getByRole("button", { name: "Start execution" }).click();
    await said(site, "Report progress and completion");
  });

  await test.step("5. Contractor raises a problem that needs a new revision, with a photograph", async () => {
    await site.getByRole("link", { name: "Raise" }).click();
    const d = site.getByRole("dialog");
    await d.getByLabel("What is the problem?").fill("Shaft opening too small");
    await d.getByLabel("Describe it").fill("The duct needs 100 mm more than the opening on the drawing.");
    await d.getByLabel("How urgent?").selectOption("high");
    await d.locator('input[type="file"]').setInputFiles({ name: "site.png", mimeType: "image/png", buffer: PNG });
    await d.getByLabel(/The drawing itself needs to change/).check();
    await d.getByRole("button", { name: "Send query" }).click();
    await expect(site.getByRole("heading", { name: "Shaft opening too small" })).toBeVisible();
    await expect(site.getByRole("img", { name: /Site photograph/ })).toBeVisible();
    await said(site, /waits for a decision/);
    await noOverflow(site);
  });

  await test.step("PM authorises the revision and stops use on site", async () => {
    await switchTo(page, "pm");
    await openDrawing(page, "Clubhouse slab");
    await page.getByRole("button", { name: "Authorise" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Deadline").fill("2099-01-15");
    await d.getByRole("button", { name: "Authorise" }).click();
    await said(page, "New revision authorised");
    await said(page, /Stop\. Do not build from R1/);
    await said(page, "Current, controlled"); // R1 stays on record until R2 is issued
  });
  await test.step("the contractor is told to stop", async () => {
    await site.goto("/overview");
    await said(site, /Stop\. Do not build from/);
    await openDrawing(site, "Clubhouse slab");
    await said(site, "Do not build. A change is being prepared");
  });
  await phone.close();

  await test.step("6. PM gets a report, an agenda and the reminder log", async () => {
    await page.goto("/reports?type=weekly");
    for (const [label, ext] of [["PDF", "pdf"], ["Excel", "xlsx"]]) {
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: label, exact: true }).click(),
      ]);
      expect(file.suggestedFilename()).toMatch(new RegExp(`^SKY-weekly-.*\\.${ext}$`));
    }
    await page.goto("/meetings");
    await page.getByRole("link", { name: /points? on the agenda/ }).click();
    await said(page, "Decisions needed");
    await page.getByRole("button", { name: "Update" }).click();
    await said(page, /Agenda is up to date/);
    await page.goto("/automation");
    await page.getByRole("button", { name: "Run the next 48 hours now" }).click();
    await said(page, /\d+ tasks? done/);
    await page.getByRole("link", { name: /^Emails/ }).click();
    await said(page, "Captured, not sent");
  });
});

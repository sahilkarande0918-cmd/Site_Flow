import { expect, type Page } from "@playwright/test";

export const BASE = process.env.E2E_URL ?? "http://localhost:3100";

export type Role = "pm" | "architect" | "structural" | "mep" | "contractor";
export const NAME: Record<Role, string> = {
  pm: "Rajesh Mehta",
  architect: "Ananya Shah",
  structural: "Vikram Patil",
  mep: "Rohan Deshmukh",
  contractor: "Suresh Jadhav",
};
const TITLE: Record<Role, string> = {
  pm: "Project Manager",
  architect: "Architect",
  structural: "Structural Consultant",
  mep: "MEP Engineer",
  contractor: "Contractor",
};

export async function login(page: Page, role: Role) {
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(`^${TITLE[role]}`) }).click();
  await page.waitForURL("**/overview");
  await expect(page.getByRole("button", { name: new RegExp(`^${NAME[role]}`) })).toBeVisible();
}
/** Uses the account menu, as a person would. */
export async function switchTo(page: Page, role: Role) {
  await page.getByRole("button", { name: /Account menu$/ }).click();
  await page.getByRole("menuitem", { name: new RegExp(NAME[role]) }).click();
  await expect(page.getByRole("button", { name: new RegExp(`^${NAME[role]}`) })).toBeVisible();
  await page.waitForLoadState("networkidle");
}
export async function openDrawing(page: Page, text: string): Promise<string> {
  const rows = (await (await page.request.get(`/api/items?q=${encodeURIComponent(text)}`)).json()) as { id: string }[];
  expect(rows.length, `${text} is visible to this person`).toBeGreaterThan(0);
  await page.goto(`/drawings/${rows[0]!.id}`);
  return rows[0]!.id;
}
export async function uploadSample(page: Page, rev: string, note: string) {
  await page.getByRole("button", { name: new RegExp(`^Upload ${rev}`) }).click();
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Use a sample drawing" }).click();
  await expect(d.getByRole("button", { name: /^Remove / })).toBeVisible();
  await d.getByLabel("What changed?").fill(note);
  await d.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByText(`${rev} uploaded`)).toBeVisible();
  await expect(d).toBeHidden();
}
export const said = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible();
/** The page exists for someone else. This person gets the "not found" screen, whatever the address. */
export async function isClosed(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByText("Not found, or not shared with you")).toBeVisible();
}
export const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

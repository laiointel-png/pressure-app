import { test, expect } from "@playwright/test";

const app = process.env.PRESSURE_TEST_SITE || "/";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(app + "#onboard");
});

test("try a bodyweight routine without entering personal details", async ({ page }) => {
  await page.click("#skip-onboarding");
  await expect(page.locator("#home-title")).toHaveText("Air squat");
  await page.reload();
  await expect(page.locator("#exercise-list .exercise-row small")).toHaveText(Array(4).fill("10 herhalingen · Eigen gewicht"));
  await page.click("#home-group-action");
  await expect(page.locator("#switch-team")).toBeHidden();
  await page.click("#group-back");
  await page.click("#add-toggle");
  await page.click("#group-selector-new");
  await expect(page.locator("#onboard-name")).toHaveValue("");
  await page.fill("#onboard-name", "Iris");
  await page.click("#onboard-submit");
  await expect(page.locator(".team-row").filter({ hasText: "Team Iris" })).toHaveCount(1);
});

test("first name is enough; direct and pasted invites preserve the team's deadline", async ({ page, browser }) => {
  await expect(page.locator("#onboard-email")).toBeHidden();
  await expect(page.locator("#onboard-deadline")).toHaveValue("22:00");
  await page.fill("#onboard-name", "Noor");
  await expect(page.locator("#onboard-group-name")).toHaveAttribute("placeholder", "Team Noor");
  await page.fill("#onboard-deadline", "21:35");
  await page.click("#onboard-submit");
  await expect(page.locator("#today-label")).toContainText("21:35");
  await page.click("#home-group-action");
  const link = await page.inputValue("#group-invite-link-input");
  const friend = await browser.newPage();
  try {
    await friend.goto(link);
    await expect(friend.locator("#invite-team-name")).toHaveText("Team Noor");
    await expect(friend.locator("#invite-team-rules")).toContainText("21:35");
    await expect(friend.locator("#onboard-deadline")).toBeHidden();
    await friend.fill("#onboard-name", "Sam");
    await friend.click("#onboard-submit");
    await expect(friend.locator("#screen-home")).toBeVisible();
    await expect(friend.locator("#action-sheet")).not.toHaveClass(/open/);
    await friend.reload();
    await expect(friend.locator("#today-label")).toContainText("21:35");
    await friend.click("#home-group-action");
    await friend.click("#group-edit-current");
    await expect(friend.locator("#deadline-input")).toBeDisabled();
    await expect(friend.locator("#deadline-note")).toContainText("groepsmaker");
  } finally {
    await friend.close();
  }
  await page.evaluate(() => localStorage.clear());
  await page.goto(app + "#onboard");
  await page.reload();
  await page.click("#onboard-group-mode-join");
  await page.fill("#onboard-group-code", link);
  await expect(page.locator("#pasted-team")).toContainText("Team Noor");
  await expect(page.locator("#pasted-team")).toContainText("21:35");
});

test("switching between templates and custom keeps both workout drafts", async ({ page }) => {
  await page.fill("#onboard-name", "Sam");
  const panel = page.locator("#onboard-routine");
  await panel.locator("summary").click();
  await panel.locator('input[value="home"]').check();
  await panel.locator(".custom-plan").click();
  await panel.getByLabel("Oefening 1", { exact: true }).selectOption("pushup");
  await panel.getByLabel("Herhalingen oefening 1").selectOption("15");
  await panel.locator('input[value="preset"]').check();
  await expect(panel.locator('input[value="home"]')).toBeChecked();
  await panel.locator(".custom-plan").click();
  await expect(panel.getByLabel("Herhalingen oefening 1")).toHaveValue("15");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.click("#onboard-submit");
  await expect(page.locator("#home-title")).toHaveText("Push-up");
  await page.reload();
  await expect(page.locator("#next-exercise-copy")).toContainText("15 herhalingen");
});

import { test, expect } from "@playwright/test";

const app = process.env.PRESSURE_TEST_SITE || "/";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    Object.defineProperty(window, "LanguageModel", { value: undefined, configurable: true });
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Test", "NotAllowedError"); };
  });
  await page.goto(app + "#onboard");
});

test("Dutch planner works locally during onboarding and saves only the confirmed workout", async ({ page }) => {
  await page.fill("#onboard-name", "Iris");
  await page.click("#coach-setup");
  const coach = page.locator("#coach-panel");
  await expect(coach.getByRole("combobox", { name: "Tijd" })).toBeFocused();
  await coach.getByRole("textbox").fill("Ik heb 5 minuten en geen gewichten. Benen!");
  await coach.getByRole("textbox").press("Enter");
  await expect(coach.getByRole("status")).toContainText("Lokale trefwoorden");
  await expect(coach.locator("li")).toHaveText(["Air squat10×", "Good morning10×", "Walking lunge10×", "Air squat10×"]);
  expect(await page.locator(".sheet-panel").evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true);
  await coach.getByText("Kies deze workout").click();
  await expect(page.locator("#onboard-routine summary")).toContainText("Eigen routine");
  await page.click("#onboard-submit");
  await page.reload();
  await expect(page.locator("#home-title")).toHaveText("Air squat");
  await expect(page.locator("#hero-check-count")).toHaveText("0/4");
  await page.click("#coach-home");
  await expect(coach.locator("li")).toHaveCount(4);
  await coach.getByText("Start Air squat").click();
  await expect(page.locator("#screen-camera")).toBeVisible();
  await expect(coach).toBeHidden();
  await expect(page.locator("#rep-count")).toHaveText("0 / 10");
});

test("local model may select an allowed OpenUI plan, never execute a command or silently change the group", async ({ page }) => {
  await page.click("#skip-onboarding");
  await page.evaluate(() => {
    window.reply = 'root = Coach([Plan(15,true,"duo")])';
    Object.defineProperty(window, "LanguageModel", { value: {
      availability: async () => "available",
      create: async () => ({
        async prompt(prompt, options) {
          window.promptText = prompt;
          window.allowed = options.responseConstraint.enum.length;
          return JSON.stringify(window.reply);
        },
        destroy() { window.destroyed = true; },
      }),
    } });
  });
  const entry = page.locator("#coach-home");
  await entry.click();
  const coach = page.locator("#coach-panel");
  await coach.getByText("Workout maken").click();
  const request = coach.getByRole("textbox");
  await request.fill("Graag afwisselen");
  await coach.getByText("Maak voorstel").click();
  await expect(coach.getByRole("status")).toContainText("AI op dit toestel");
  await expect(coach.locator("li").first()).toHaveText("Goblet squat20×");
  const model = await page.evaluate(() => [window.destroyed, window.allowed, window.promptText.includes(state.user.id)]);
  expect(model).toEqual([true, 18, false]);
  await page.evaluate(() => { window.reply = "root = Coach([ApproveWorkout()])"; });
  await request.fill("10 min zonder gewichten");
  await request.press("Enter");
  await expect(coach.getByRole("status")).toContainText("Lokale trefwoorden");
  await expect(coach.locator("li").first()).toHaveText("Air squat15×");
  await page.keyboard.press("Escape");
  await expect(entry).toBeFocused();
  await expect(page.locator("#mission-copy")).toContainText("10 herhalingen");
  await expect(page.locator("#hero-check-count")).toHaveText("0/4");
  await entry.click();
  await coach.getByText("Workout maken").click();
  await coach.getByText("Voorstel bekijken").click();
  await expect(page.locator("#create-routine summary")).toContainText("Eigen routine");
  await page.click("#create-group-form [type=submit]");
  await page.click("#sheet-secondary");
  await page.click("#group-back");
  await page.reload();
  await expect(page.locator("#mission-copy")).toContainText("15 herhalingen");
});

test("member sees group progress, no group edit controls; coach bundle failure keeps training available", async ({ page }) => {
  await page.click("#skip-onboarding");
  await page.evaluate(() => {
    state.group.joined = true;
    state.membersByGroup[state.group.id] = [{ userId: "test", displayName: "Tess" }];
  });
  const block = route => route.abort();
  await page.route("**/dist/coach.js*", block);
  await page.click("#coach-home");
  await expect(page.locator("#sheet-message")).toContainText("niet laden");
  await page.click("#sheet-primary");
  await page.unroute("**/dist/coach.js*", block);
  await page.click("#coach-home");
  const coach = page.locator("#coach-panel");
  await expect(coach).toContainText("Groepsdoel · 0/2");
  await expect(coach.getByText("Workout maken")).toHaveCount(0);
  await expect(coach).toContainText("De groepsmaker kiest de routine");
  await page.getByRole("button", {name: "Coach sluiten"}).click();
  await expect(page.locator("#open-camera")).toBeEnabled();
});

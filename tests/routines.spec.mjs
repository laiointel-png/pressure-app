import { test, expect } from "@playwright/test";

const app = process.env.PRESSURE_TEST_SITE || "/";

async function setup(page) {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(app + "#onboard");
  await page.fill("#onboard-name", "Iris");
  await page.fill("#onboard-group-name", "Ochtendclub");
  await page.click("#onboard-routine summary");
}

test("four templates, keyboard rep choice, restored draft and separate group plans", async ({ page }) => {
  await setup(page);
  const panel = page.locator("#onboard-routine");
  await expect(panel.locator(".routine-options input")).toHaveCount(4);
  for (const [preset, first] of [["full", "Goblet squat"], ["legs", "Air squat"], ["duo", "Air squat"], ["home", "Air squat"]]) {
    await panel.locator('[value="' + preset + '"]').first().check();
    await expect(panel.locator(".routine-order li").first()).toContainText(first);
  }
  await panel.getByRole("radio", { name: "10" }).press("ArrowRight");
  await expect(panel.locator(".routine-total")).toContainText("48 herhalingen · Eigen gewicht");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem(ONBOARD_DRAFT_KEY))?.routine?.steps[0].reps)).toBe(12);
  await page.reload();
  await expect(panel.locator("summary")).toContainText("Thuis · 4 × 12");
  await page.click("#onboard-submit");
  await expect(page.locator("#exercise-list .exercise-row small")).toHaveText(Array(4).fill("12 herhalingen · Eigen gewicht"));
  await page.click("#add-toggle");
  await page.click("#group-selector-new");
  await page.fill("#group-name-input", "Kracht");
  await page.click("#create-routine summary");
  await page.check('#create-routine input[value="legs"]');
  await page.check('#create-routine input[value="15"]');
  await page.click("#create-group-form [type=submit]");
  await expect(page.locator("#trace-title")).toHaveText("Benen");
  await expect(page.locator("#mission-copy")).toContainText("15 herhalingen");
  await page.locator(".team-row").filter({ hasText: "Ochtendclub" }).click();
  await expect(page.locator("#trace-title")).toHaveText("Thuis");
  await expect(page.locator("#mission-copy")).toContainText("12 herhalingen");
});

test("custom order and targets travel by invite, gate completion and stay fixed today", async ({ page, browser }) => {
  await setup(page);
  await page.click("#onboard-routine .custom-plan");
  const panel = page.locator("#onboard-routine");
  await panel.getByLabel("Oefening 1", { exact: true }).selectOption("pushup");
  await panel.getByLabel("Herhalingen oefening 1").selectOption("12");
  await panel.getByLabel("Herhalingen oefening 2").selectOption("20");
  await expect(panel.locator(".routine-total")).toContainText("52 herhalingen");
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.click("#onboard-submit");
  await page.click("#home-group-action");
  const friend = await browser.newPage();
  try {
    await friend.goto(await page.inputValue("#group-invite-link-input"));
    await expect(friend.locator("#invite-team-rules")).toContainText("Eigen routine · 52 reps");
    await friend.fill("#onboard-name", "Sam");
    await friend.click("#onboard-submit");
    await expect(friend.locator("#screen-home")).toBeVisible();
    await friend.reload();
    await expect(friend.locator("#home-title")).toHaveText("Push-up");
    await expect(friend.locator("#next-exercise-copy")).toContainText("12 herhalingen");
    await friend.click("#home-group-action");
    await friend.click("#group-routine");
    await expect(friend.locator("#create-routine input")).toHaveCount(0);
    await expect(friend.locator("#create-routine li").nth(1)).toContainText("20×");
  } finally {
    await friend.close();
  }
  await page.click("#group-back");
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Test", "NotAllowedError"); };
  });
  await page.click("#open-camera");
  const count = amount => page.evaluate(value => {
    vision.counter.count = value;
    updateTraceGateUI();
  }, amount);
  await count(11);
  await expect(page.locator("#rep-count")).toContainText("11 / 12");
  await expect(page.locator("#simulate-verify")).toBeDisabled();
  await count(12);
  await page.click("#simulate-verify");
  await page.click("#sheet-secondary");
  await expect(page.locator("#mission-copy")).toContainText("20 herhalingen");
  await page.click("#home-group-action");
  await page.click("#group-routine");
  await expect(page.locator("#create-routine")).toContainText("morgen");
  await page.check('#create-routine input[value="preset"]');
  await page.check('#create-routine input[value="duo"]');
  await page.click("#create-group-form [type=submit]");
  await expect(page.locator("#sheet-title")).toHaveText("Routine opgeslagen");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true, value: { writeText: async link => { window.copiedInvite = link; } },
    });
  });
  await page.click("#sheet-primary");
  await expect.poll(() => page.evaluate(() => {
    if (!window.copiedInvite) return null;
    return decodeInvitePayload(new URL(window.copiedInvite).searchParams.get("g")).routine.preset;
  })).toBe("duo");
  await page.click("#sheet-primary");
  await page.click("#group-back");
  await page.reload();
  await expect(page.locator("#trace-title")).toHaveText("Eigen routine");
  await expect(page.locator("#hero-check-count")).toHaveText("1/4");
  await page.evaluate(() => {
    const records = loadModel().workouts;
    records[workoutKey].day = localDay(-1);
    saveModel({ workouts: records });
  });
  await page.reload();
  await expect(page.locator("#hero-check-count")).toHaveText("0/4");
  await expect(page.locator("#trace-title")).toHaveText("Dubbele ronde");
});

test("invalid or legacy plans fall back to four tracked exercises with ten reps", async ({ page }) => {
  await setup(page);
  await page.click("#onboard-submit");
  await page.evaluate(() => {
    state.group.routine = { preset: "custom", steps: Array(4).fill({ id: "pushup", reps: 1 }) };
    persistCoreState();
  });
  await page.reload();
  await expect(page.locator("#home-title")).toHaveText("Goblet squat");
  await expect(page.locator("#mission-copy")).toContainText("10 herhalingen");
});

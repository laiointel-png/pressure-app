import { test, expect } from "@playwright/test";

const app = process.env.PRESSURE_TEST_SITE || "/";

async function create(page, group) {
  await page.goto(app + "#onboard");
  await page.fill("#onboard-name", "Iris");
  await page.fill("#onboard-group-name", group);
  await page.click("#onboard-submit");
  await expect(page.locator("#screen-home")).toBeVisible();
}

async function startAnother(page, name) {
  await page.click("#add-toggle");
  await page.click("#group-selector-new");
  await expect(page.locator("#group-name-input")).toHaveValue("");
  await page.fill("#group-name-input", name);
  await page.click("#create-group-form [type=submit]");
  await expect(page.locator("#home-group-title")).toContainText(name);
}

test("daily overview isolates training, theme, edits and completion by group", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await create(page, "Noord");
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Test", "NotAllowedError"); };
  });
  await page.click("#open-camera");
  await expect(page.locator(".camera-caption .team-label")).toContainText("Noord");
  await page.evaluate(() => {
    vision.counter.count = 10;
    updateTraceGateUI();
  });
  await page.click("#simulate-verify");
  await page.click("#sheet-secondary");
  await expect(page.locator("#open-total")).toHaveText("3 oefeningen open");
  await startAnother(page, "Zuid");
  await expect(page.locator("html")).toHaveAttribute("data-team-color", "groen");
  await startAnother(page, "West");
  await expect(page.locator("html")).toHaveAttribute("data-team-color", "rood");
  await expect(page.locator("#daily-count")).toHaveText("1/12 gedaan");
  await expect(page.locator("#open-total")).toHaveText("11 oefeningen open");
  await expect(page.locator(".team-row")).toHaveCount(3);
  const north = page.locator(".team-row").filter({ hasText: "Noord" });
  await north.press("Enter");
  await expect(north).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-team-color", "oranje");
  await expect(page.locator("#hero-check-count")).toHaveText("1/4");
  await page.click('[data-screen-target="group"]');
  await page.click("#group-edit-current");
  await expect(page.locator("#group-name-input")).toHaveValue("Noord");
  await page.fill("#group-name-input", "Noord & <Team>");
  await page.locator("#create-theme label").nth(4).click();
  await page.fill("#deadline-input", "08:15");
  await page.click("#create-group-form [type=submit]");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-team-color", "paars");
  await expect(north).toContainText("08:15");
  await expect(north).toContainText("Noord & <Team>");
  await expect(north).toContainText("1/4");
  for (const screen of ["home", "group", "rank", "profile", "billing"]) {
    if (screen === "billing") await page.click("#payment-button");
    else await page.click('[data-screen-target="' + screen + '"]');
    await expect(page.locator(".active.screen .team-label").first()).toContainText("Noord");
    expect(await page.locator(".active.screen").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await expect(page.locator("#payment-options")).toBeHidden();
  await page.evaluate(() => {
    state.todayChecks = 4;
    saveWorkout();
    showScreen("success");
  });
  await page.click("#success-next-team");
  await expect(page.locator("#home-group-title")).toContainText("West");
  await expect(page.locator("#daily-count")).toHaveText("4/12 gedaan");
  await expect(page.locator("#hero-check-count")).toHaveText("0/4");
});

test("invitations do not add a placeholder or replace an existing team", async ({ page, browser, baseURL }) => {
  await create(page, "Club");
  await page.click("#home-group-action");
  const invite = await page.inputValue("#group-invite-link-input");
  const friend = await browser.newPage({ baseURL });
  try {
    await friend.goto(invite);
    await friend.fill("#onboard-name", "Sam");
    await friend.click("#onboard-submit");
    await expect(friend.locator("#action-sheet")).toBeHidden();
    await expect(friend.locator(".team-row")).toHaveCount(1);
    await expect(friend.locator(".team-row")).toContainText("Club");
    await startAnother(friend, "Avond");
    await friend.click("#home-group-action");
    const link = await friend.inputValue("#group-invite-link-input");
    await page.click("#group-back");
    await page.click("#add-toggle");
    await page.click("#join-another");
    await expect(page.locator("#onboard-name")).toBeHidden();
    await expect(page.locator("#skip-onboarding")).toBeHidden();
    await page.fill("#onboard-group-code", link);
    await page.click("#onboard-submit");
    await expect(page.locator("#screen-home")).toBeVisible();
    await page.reload();
    await expect(page.locator(".team-row")).toHaveCount(2);
    await expect(page.locator("#home-group-title")).toContainText("Avond");
    await expect(page.locator("html")).toHaveAttribute("data-team-color", "groen");
    await page.goto(invite);
    await page.click("#onboard-back");
    await expect(page.locator(".team-row")).toHaveCount(2);
    await expect(page.locator("#home-group-title")).toContainText("Avond");
  } finally {
    await friend.close();
  }
});

test("old scores reset daily and switching via score link requires confirmation", async ({ page }) => {
  await create(page, "Ochtend");
  const score = await page.evaluate(() => {
    const model = loadModel();
    const day = localDay();
    model.workouts = { [JSON.stringify([state.user.id, state.group.id])]: { day: localDay(-1), checks: 4 } };
    saveModel(model);
    return encodeInvitePayload({ v: 1, group: state.group.id, name: "Sam", id: "score_1234567890", checks: 2, day });
  });
  await page.reload();
  await startAnother(page, "Avond");
  await expect(page.locator("#daily-count")).toHaveText("0/8 gedaan");
  await page.goto(app + "#rank?score=" + score);
  await expect(page.locator("#sheet-title")).toContainText("Ochtend");
  await page.click("#sheet-secondary");
  await expect(page.locator("#screen-rank .team-label")).toContainText("Avond");
  await page.goto(app + "#rank?score=" + score);
  await page.click("#sheet-primary");
  await expect(page.locator("#sheet-title")).toContainText("Sam");
  await page.click("#sheet-primary");
  await expect(page.locator("#screen-rank .team-label")).toContainText("Ochtend");
  await expect(page.locator("#leaderboard-list")).toContainText("Sam");
});

test("onboarding previews the theme and persists it", async ({ page }) => {
  await page.goto(app + "#onboard");
  await page.fill("#onboard-name", "Noor");
  await page.fill("#onboard-group-name", "Morgen");
  await page.click("#team-rules summary");
  await page.getByRole("radio", { name: /Vuur/ }).press("ArrowRight");
  await expect(page.locator("html")).toHaveAttribute("data-team-color", "groen");
  await page.fill("#onboard-deadline", "08:00");
  await page.click("#onboard-submit");
  await expect(page.locator("#screen-home")).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-team-color", "groen");
  await expect(page.locator(".team-row")).toContainText("08:00");
  await expect(page.locator("#hero-check-count")).toHaveText("0/4");
});

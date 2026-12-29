import { test, expect } from "@playwright/test";

const app = process.env.PRESSURE_TEST_SITE || "/";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Test", "NotAllowedError"); };
  });
  await page.goto(app + "#onboard");
});

async function add(page, ...exercises) {
  for (const id of exercises) await page.locator("[data-add=" + id + "]").click();
}

async function complete(page, reps) {
  await expect(page.locator("#rep-count")).toHaveText("0 / " + reps);
  await page.evaluate(count => {
    vision.counter.count = count;
    vision.counter.totalMs = count * 2500;
    updateTraceGateUI();
  }, reps);
  await page.click("#simulate-verify");
}

test("build from scratch by tap, keyboard and drag; save, reload and finish a five-step routine", async ({ page }) => {
  await page.click("#skip-onboarding");
  await page.click("#build-workout");
  await expect(page.locator("#builder-save")).toBeDisabled();
  await page.fill("#workout-name", "Zelf <sterk>");
  await add(page, "air", "lunge", "pushup");
  const steps = page.locator("#builder-steps li");
  await steps.first().getByRole("combobox").selectOption("8");
  await steps.first().getByRole("button", { name: /omlaag/ }).press("Enter");
  await expect(steps.nth(1).getByRole("combobox")).toHaveValue("8");
  await steps.first().evaluate(row => row.scrollIntoView({ block: "center" }));
  await steps.nth(1).locator(".grip").dragTo(steps.first().locator("strong"));
  await expect(steps.first()).toContainText("Air squat");
  await steps.first().getByRole("button", { name: /dupliceren/ }).click();
  await expect(steps.nth(1).getByRole("combobox")).toHaveValue("8");
  await steps.nth(1).getByRole("button", { name: /verwijderen/ }).click();
  await add(page, "morning", "air");
  await expect(page.locator("#builder-total")).toContainText("5/12 · 48 reps");
  await page.click("#builder-save");
  await expect(page.locator("#sheet-title")).toHaveText("Toegevoegd aan Vandaag");
  await page.click("#sheet-secondary");
  await page.reload();
  await expect(page.locator("#trace-title")).toHaveText("Zelf <sterk>");
  await expect(page.locator("#exercise-list strong")).toHaveText(["Air squat", "Walking lunge", "Push-up", "Good morning", "Air squat"]);
  await expect(page.locator("#home-progress")).toHaveAttribute("aria-valuemax", "5");
  await page.click("#open-camera");
  for (let position = 1; position <= 5; position++) {
    await expect(page.locator("#camera-step-label")).toHaveText("Oefening " + position + " van 5");
    await complete(page, position === 1 ? 8 : 10);
    if (position < 5) await page.click("#sheet-primary");
  }
  await expect(page.locator("#success-title")).toContainText("5/5");
  await page.click("#coach-result");
  await expect(page.locator("#coach-panel")).toContainText("48 reps");
  await page.click("#coach-close");
  await page.click("#success-back");
  await page.reload();
  await expect(page.locator("#daily-count")).toHaveText("5/5 gedaan");
  await page.click("#home-rank-action");
  await expect(page.locator("#leaderboard-list")).toContainText("5/5");
});

test("save two workouts, edit separately, train solo, cancel deletion then remove without affecting a group", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.click("#skip-onboarding");
  await page.click("#build-workout");
  await page.fill("#workout-name", "Extra");
  await add(page, "pushup", "lunge");
  await page.click("#builder-save-only");
  await page.click("#builder-new");
  await page.fill("#workout-name", "Thuis kort");
  await add(page, "air");
  await page.click("#builder-save");
  await page.reload();
  const saved = page.locator("#saved-workouts article");
  await expect(saved).toHaveCount(2);
  await saved.last().getByText("Bewerken").click();
  await page.locator("#builder-steps select").first().selectOption("5");
  await page.click("#builder-save");
  await expect(saved).toHaveCount(2);
  await saved.first().getByText("Los trainen").click();
  await expect(page.locator("#camera-title")).toHaveText("Push-up");
  await complete(page, 5);
  await page.click("#sheet-primary");
  await expect(page.locator("#camera-title")).toHaveText("Walking lunge");
  await complete(page, 10);
  await expect(page.locator("#sheet-message")).toContainText("15 reps");
  await page.click("#sheet-primary");
  await expect(page.locator("#daily-count")).toHaveText("0/4 gedaan");
  expect(await page.evaluate(() => [state.verifiedCount, state.streak, workout.sets.length])).toEqual([0, 0, 0]);
  await page.click("#my-workouts");
  await saved.first().getByText("Verwijderen").click();
  await page.click("#sheet-secondary");
  await expect(saved).toHaveCount(2);
  await saved.first().getByText("Verwijderen").click();
  await page.click("#sheet-primary");
  await expect(saved).toHaveCount(1);
  await saved.first().getByText("Toevoegen aan Vandaag").click();
  await page.click("#sheet-primary");
  await page.click("#sheet-primary");
  await complete(page, 10);
  await expect(page.locator("#success-title")).toContainText("1/1");
});

test("long onboarding workout travels by invite; a joining member can make a private workout only", async ({ page, browser }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.fill("#onboard-name", "Iris");
  await page.fill("#onboard-group-name", "De ochtendploeg");
  await page.click("#build-onboard");
  await page.fill("#workout-name", "12 × benen en rug");
  await add(page, ...Array(12).fill("morning"));
  await expect(page.locator("[data-add=air]")).toBeDisabled();
  expect(await page.locator("#screen-builder").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.click("#builder-save");
  await expect(page.locator("#onboard-name")).toHaveValue("Iris");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem(ONBOARD_DRAFT_KEY))?.routine.steps.length)).toBe(12);
  await page.reload();
  await expect(page.locator("#onboard-routine summary")).toContainText("12 × benen en rug");
  await page.click("#onboard-submit");
  await expect(page.locator("#daily-count")).toHaveText("0/12 gedaan");
  await page.click("#my-workouts");
  await expect(page.locator("#saved-workouts")).toContainText("12 × benen en rug");
  await page.click("#builder-back");
  await page.click("#home-group-action");
  const friend = await browser.newPage();
  try {
    await friend.goto(await page.inputValue("#group-invite-link-input"));
    await friend.fill("#onboard-name", "Kris");
    await friend.click("#onboard-submit");
    await expect(friend.locator("#trace-title")).toHaveText("12 × benen en rug");
    await expect(friend.locator("#hero-check-count")).toHaveText("0/12");
    await expect(friend.locator("#edit-workout")).toBeHidden();
    await friend.click("#build-workout");
    await add(friend, "squat");
    await friend.click("#builder-save");
    await expect(friend.locator("#saved-workouts")).not.toContainText("Toevoegen aan Vandaag");
    await friend.click("#builder-back");
    await expect(friend.locator("#hero-check-count")).toHaveText("0/12");
  } finally { await friend.close(); }
});

test("group builder preserves form data, cancellation and a started routine across different daily goals", async ({ page }) => {
  await page.fill("#onboard-name", "Sam");
  await page.click("#onboard-submit");
  await page.click("#add-toggle");
  await page.click("#group-selector-new");
  await page.fill("#group-name-input", "Groep B");
  await page.fill("#deadline-input", "18:15");
  await page.click("#build-create");
  await add(page, "pushup", "air");
  await page.click("#builder-save");
  await expect(page.locator("#group-name-input")).toHaveValue("Groep B");
  await expect(page.locator("#deadline-input")).toHaveValue("18:15");
  await page.click("#create-group-form [type=submit]");
  await expect(page.locator("#daily-count")).toHaveText("0/6 gedaan");
  await page.click("#open-camera");
  await complete(page, 10);
  await page.click("#sheet-secondary");
  await page.click("#edit-workout");
  await add(page, "hinge");
  await page.click("#builder-back");
  await page.click("#sheet-secondary");
  await expect(page.locator("#hero-check-count")).toHaveText("1/2");
  await page.click("#build-workout");
  await add(page, "lunge");
  await page.click("#builder-save");
  await expect(page.locator("#sheet-title")).toHaveText("Ingepland voor morgen");
  await page.reload();
  await expect(page.locator("#hero-check-count")).toHaveText("1/2");
  await expect(page.locator("#daily-count")).toHaveText("1/6 gedaan");
  await page.evaluate(() => {
    const records = loadModel().workouts;
    records[workoutKey].day = localDay(-1);
    saveModel({ workouts: records });
  });
  await page.reload();
  await expect(page.locator("#daily-count")).toHaveText("0/5 gedaan");
  await expect(page.locator("#home-title")).toHaveText("Walking lunge");
});

test("touch drag on a phone keeps the rep target with the exercise", async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await page.goto(app + "#onboard");
    await page.tap("#build-onboard");
    await page.tap("[data-add=air]");
    await page.tap("[data-add=pushup]");
    const rows = page.locator("#builder-steps li");
    await rows.first().getByRole("combobox").selectOption("25");
    await rows.first().evaluate(row => row.scrollIntoView({ block: "center" }));
    const start = await rows.first().locator(".grip").boundingBox();
    const end = await rows.last().locator(".grip").boundingBox();
    const session = await page.context().newCDPSession(page);
    const touch = (type, top) => session.send("Input.dispatchTouchEvent", {
      type, touchPoints: top === undefined ? [] : [{ x: start.x + 15, y: top + 20 }],
    });
    await touch("touchStart", start.y);
    await touch("touchMove", (start.y + end.y) / 2);
    await touch("touchMove", end.y);
    await touch("touchEnd");
    await expect(rows.first()).toContainText("Push-up");
    await expect(rows.last().getByRole("combobox")).toHaveValue("25");
    await page.tap("#builder-save");
    await page.tap("#skip-onboarding");
    await expect(page.locator("#home-title")).toHaveText("Push-up");
    await expect(page.locator("#hero-check-count")).toHaveText("0/2");
  } finally { await page.close(); }
});

test("owner appends to the active workout; quota errors never dismiss a draft", async ({ page }) => {
  await page.click("#skip-onboarding");
  await page.click("#edit-workout");
  await expect(page.locator("#builder-steps li")).toHaveCount(4);
  await add(page, "hinge");
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith("pressure.workouts.")) throw new DOMException("Test", "QuotaExceededError");
      write.call(this, key, value);
    };
  });
  await page.click("#builder-save");
  await expect(page.locator("#sheet-title")).toHaveText("Niet opgeslagen");
  await page.click("#sheet-primary");
  await expect(page.locator("#builder-steps li")).toHaveCount(5);
  await page.keyboard.press("Escape");
  await page.click("#sheet-secondary");
  await expect(page.locator("#hero-check-count")).toHaveText("0/4");
});

test("custom name, targets and finish survive the prototype API", async ({ page, request }) => {
  const api = process.env.PRESSURE_TEST_API;
  test.skip(!api, "Requires a disposable Pressure API");
  expect(new URL(api).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.fill("#onboard-name", "Iris");
  await page.click("#onboard-connections summary");
  await page.fill("#onboard-api-base", api);
  await page.click("#onboard-submit");
  await page.click("#build-workout");
  await page.fill("#workout-name", "Snel starten");
  await add(page, "hinge", "air", "morning", "lunge", "squat");
  await page.locator("#builder-steps select").first().selectOption("30");
  await page.click("#builder-save");
  await expect(page.locator("#sheet-title")).toHaveText("Toegevoegd aan Vandaag");
  const id = await page.evaluate(() => state.group.id);
  const stored = await (await request.get(api + "/api/groups/" + id)).json();
  expect(stored.group.routine.name).toBe("Snel starten");
  expect(stored.group.routine.steps).toHaveLength(5);
  expect(stored.group.routine.steps[0]).toEqual({ id: "hinge", reps: 30 });
  await page.click("#sheet-primary");
  for (let index = 0; index < 5; index++) {
    const sent = page.waitForResponse(response => response.url().endsWith("/api/checkins") && response.request().method() === "POST");
    await complete(page, index ? 10 : 30);
    const { checkin } = await (await sent).json();
    expect(checkin.checks_total).toBe(5);
    expect(checkin.checks_completed).toBe(index + 1);
    expect(checkin.verified).toBe(index === 4);
    if (index < 4) await page.click("#sheet-primary");
    else expect(checkin.finishedAt).toBeGreaterThan(0);
  }
});

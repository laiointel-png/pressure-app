import { test, expect } from "@playwright/test";

const app = process.env.PRESSURE_TEST_SITE || "/";

async function setup(page, name, invite, apiBase) {
  await page.goto(invite || app + "#onboard");
  await page.fill("#onboard-name", name);
  if (!invite) await page.fill("#onboard-group-name", "Maandagteam");
  if (apiBase) {
    await page.locator("#onboard-api-base").evaluate(input => { input.closest("details").open = true; });
    await page.fill("#onboard-api-base", apiBase);
  }
  await page.click("#onboard-submit");
  await expect(page.locator("#screen-home")).toBeVisible();
  if (invite) await expect(page.locator("#action-sheet")).not.toHaveClass(/open/);
}

async function finishExercise(page) {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Test", "NotAllowedError"); };
  });
  await page.click("#open-camera");
  await page.evaluate(() => {
    vision.counter.count = 10;
    updateTraceGateUI();
  });
  await page.click("#simulate-verify");
  await page.click("#sheet-secondary");
}

async function copyScore(page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true, value: { writeText: async link => { window.copiedScore = link; } },
    });
  });
  await page.click('[data-screen-target="rank"]');
  await page.click("#share-score");
  await page.click("#sheet-primary");
  await expect(page.locator("#sheet-title")).toHaveText("Scorelink gekopieerd");
  await page.click("#sheet-primary");
  return page.evaluate(() => window.copiedScore);
}

test("friends exchange daily scores by link without publishing other data", async ({ browser, page, baseURL }) => {
  const friend = await browser.newPage({ baseURL, viewport: { width: 320, height: 568 } });
  try {
    await setup(page, "Sam");
    await page.click("#home-group-action");
    const invite = await page.inputValue("#group-invite-link-input");
    await setup(friend, "Noor", invite);
    await page.click("#group-back");
    await finishExercise(page);
    const link = await copyScore(page);
    const url = new URL(link);
    expect(url.search).toBe("");
    const payload = JSON.parse(Buffer.from(url.hash.split("=")[1], "base64url").toString());
    expect(Object.keys(payload).sort()).toEqual(["checks", "day", "group", "id", "name", "v"]);
    expect(payload.checks).toBe(1);

    await friend.goto(link);
    await expect(friend.locator("#sheet-title")).toHaveText("Sam · 1/4");
    await friend.click("#sheet-secondary");
    await expect(friend.locator("#leaderboard-list li")).toHaveCount(1);
    await friend.goto(link);
    await friend.click("#sheet-primary");
    const rows = friend.locator("#leaderboard-list li");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Sam");
    await expect(rows.first()).toContainText("1/4");
    expect(await friend.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await friend.reload();
    await expect(rows).toHaveCount(2);
    await friend.click("#rank-total");
    await expect(rows).toHaveCount(1);
    await friend.click("#rank-day");
    await friend.click('[data-screen-target="group"]');
    await expect(friend.locator("#member-list")).toContainText("1/4 klaar · via link");

    await page.click("#close-rank");
    await finishExercise(page);
    const updated = await copyScore(page);
    await friend.click("#group-scores");
    await friend.click("#score-import summary");
    await friend.fill("#score-link", updated);
    await friend.click("#score-form button");
    await friend.click("#sheet-primary");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("2/4");
    await friend.goto(link);
    await friend.click("#sheet-primary");
    await expect(friend.locator("#sheet-message")).toContainText("hogere score");
    await friend.click("#sheet-secondary");
    await expect(rows.first()).toContainText("2/4");

    for (const change of [{ day: "1999-1-1" }, { group: "other" }, { checks: 9 }]) {
      url.hash = "rank?score=" + Buffer.from(JSON.stringify({ ...payload, ...change })).toString("base64url");
      await friend.goto(url.href);
      await expect(friend.locator("#sheet-title")).toHaveText("Score niet toegevoegd");
      await friend.click("#sheet-secondary");
    }
    await expect(friend.locator("#hero-check-count")).toHaveText("0/4");
    await friend.evaluate(() => {
      const book = readScoreBook();
      book.day = localDay(-1);
      saveModel({ scoreBook: book });
    });
    await friend.reload();
    await expect(rows).toHaveCount(1);
  } finally {
    await friend.close();
  }
});

test("finish links rank the earliest finish separately from the shortest duration", async ({ page, browser, baseURL }) => {
  const friend = await browser.newPage({ baseURL, viewport: { width: 320, height: 640 } });
  try {
    await setup(page, "Zoe");
    await page.click("#home-group-action");
    await setup(friend, "Anne", await page.inputValue("#group-invite-link-input"));
    const finish = (target, secondsAgo, duration) => target.evaluate(({ secondsAgo, duration }) => {
      state.todayChecks = 4;
      workout.finishedAt = Date.now() - secondsAgo * 1000;
      workout.startedAt = workout.finishedAt - duration * 1000;
      saveWorkout();
      showScreen("home");
    }, { secondsAgo, duration });
    await finish(page, 180, 312);
    await finish(friend, 10, 159);
    const link = await copyScore(page);
    await friend.goto(link);
    await friend.click("#sheet-primary");
    const board = friend.locator("#rank-finish li");
    await expect(board.first()).toContainText("#1Zoe");
    await expect(board.first()).toContainText("5 min 12 s");
    await expect(board.last()).toContainText("2 min 39 s · Snelste");
    await expect(friend.locator("#leaderboard-list li").first()).toHaveAttribute("data-place", "1");
    await expect(friend.locator("#leaderboard-list li").last()).toHaveAttribute("data-place", "2");
    await friend.reload();
    await expect(board.locator("time")).toHaveCount(2);
    await friend.click("#rank-total");
    await expect(friend.locator("#rank-finish")).toBeHidden();
  } finally {
    await friend.close();
  }
});

test("connected scores refresh and survive a temporary outage", async ({ page }) => {
  await setup(page, "Noor");
  let checks = 1;
  let offline = false;
  await page.route("**/api/checkins/*/today?*", async route => {
    if (offline) return route.abort();
    const url = new URL(route.request().url());
    const group_id = url.pathname.split("/").at(-2);
    const date = url.searchParams.get("day");
    await route.fulfill({ json: { group_id, date, checkins: [
      { group_id, date, user_id: "friend", display_name: "<b>Sam</b>", checks_completed: checks },
    ] } });
  });
  await page.evaluate(() => { state.apiBase = location.origin; });
  await page.click("#home-rank-action");
  const first = page.locator("#leaderboard-list li").first();
  await expect(first).toContainText("1/4");
  await expect(first.locator("b")).toHaveCount(0);
  await expect(page.locator("#share-score")).toBeHidden();
  checks = 4;
  await page.evaluate(() => refreshVisibleScores());
  await expect(first).toContainText("4/4");
  offline = true;
  await page.evaluate(() => refreshVisibleScores());
  await expect(page.locator("#score-status")).toContainText("Geen verbinding");
  await expect(first).toContainText("4/4");
});

test("two browsers and the prototype API share an exercise automatically", async ({ page, browser, baseURL }) => {
  const apiBase = process.env.PRESSURE_TEST_API;
  test.skip(!apiBase, "Requires a disposable local Pressure API");
  expect(new URL(apiBase).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  const friend = await browser.newPage({ baseURL });
  try {
    await setup(page, "Sam", null, apiBase);
    await page.click("#home-group-action");
    const invite = await page.inputValue("#group-invite-link-input");
    await setup(friend, "Noor", invite, apiBase);
    await friend.click("#home-rank-action");
    await expect(friend.locator("#leaderboard-list li")).toHaveCount(2);
    await expect(friend.locator("#leaderboard-list li[data-place='1']")).toHaveCount(2);
    await page.click("#group-back");
    await finishExercise(page);
    await expect(friend.locator("#leaderboard-list li").first()).toContainText("1/4", { timeout: 22000 });
    await expect(friend.locator("#leaderboard-list li").first()).toContainText("Sam");
    await page.evaluate(async () => {
      state.todayChecks = 4;
      workout.finishedAt = Date.now();
      workout.startedAt = workout.finishedAt - 197000;
      saveWorkout();
      await upsertCheckinToBackend();
    });
    await friend.evaluate(() => syncCheckinsFromBackend());
    await expect(friend.locator("#rank-finish")).toContainText("3 min 17 s");
  } finally {
    await friend.close();
  }
});

import { test, expect } from "@playwright/test";

const app = process.env.PRESSURE_TEST_SITE || "/";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Test", "NotAllowedError"); };
  });
  await page.goto(app + "#onboard");
  await page.click("#skip-onboarding");
  await page.click("#build-workout");
});

test("filter, choose by keyboard, tap, reorder and reload a workout with new tracked exercises", async ({ page }) => {
  const search = page.locator("#exercise-search");
  const results = page.locator("#exercise-catalog [data-add]:visible");
  await expect(results).toHaveCount(31);
  await page.fill("#workout-name", "Schouders & core");
  await page.selectOption("#exercise-category", "Schouders");
  await page.selectOption("#exercise-equipment", "dumbbell");
  await search.fill("lateral raise");
  await expect(results).toHaveCount(2);
  await page.selectOption("#exercise-equipment", "body weight");
  await expect(page.locator("#exercise-empty")).toBeVisible();
  await expect(results).toHaveCount(0);
  await page.click("#exercise-reset");
  await expect(search).toBeFocused();
  await search.fill("standing bent over two arm");
  await expect(page.locator("#exercise-count")).toHaveText("1 oefening");
  await search.press("Enter");
  await expect(page.locator("[data-add=kickback]")).toBeFocused();
  await page.keyboard.press("Enter");
  await search.fill("jumping jack");
  await page.getByRole("button", { name: "Voorbeeld van Jumping jack" }).click();
  await expect(page.locator("#movement-example video")).toBeVisible();
  await expect(page.locator("#sheet-primary")).toHaveText("Toevoegen aan workout");
  await page.click("#sheet-primary");
  await search.fill("bridge");
  await page.click("[data-add=bridge]");
  await page.click("#builder-jump");
  await expect(page.locator("#builder-order")).toBeFocused();
  await page.locator("#builder-steps [data-action=up]").nth(1).click();
  await page.locator("#builder-steps select").first().selectOption("5");
  await page.click("#builder-save");
  await page.click("#sheet-secondary");
  await page.reload();
  await expect(page.locator("#exercise-list strong")).toHaveText(["Jumping jack", "Triceps kickback", "Glute bridge"]);
  await expect(page.locator("#mission-copy")).toContainText("5 herhalingen. Kijk naar de telefoon");
  await page.click("#home-example");
  const demo = page.locator("#movement-example");
  await expect(demo.locator("video")).toBeVisible();
  await expect(demo.locator(".form-angle")).toBeHidden();
  await expect(demo.locator(".form-speed")).toBeVisible();
  await page.click("#sheet-primary");
  await expect(page.locator("#camera-title")).toHaveText("Jumping jack");
  await expect(page.locator("#camera-source")).toHaveText("Trace pack 3224");
  await expect(page.locator("#rep-count")).toHaveText("0 / 5");
  const counts = await page.evaluate(() => {
    const counter = vision.counter;
    let time = 0;
    function hold(arms, legs) {
      const points = [];
      for (const offset of [0, 1]) {
        const direction = offset ? 1 : -1;
        const joint = (horizontal, vertical) => ({ x: 0.5 + direction * horizontal, y: vertical, visibility: 1 });
        points[11 + offset] = joint(0.08, 0.32);
        points[15 + offset] = joint(0.13, arms ? 0.1 : 0.55);
        points[23 + offset] = joint(0.06, 0.56);
        points[27 + offset] = joint(legs ? 0.18 : 0.05, 0.92);
      }
      for (let frame = 0; frame < 5; frame++) {
        time += 100;
        counter.observe(currentExercise().movement, points, 1, time);
      }
      return counter.count;
    }
    const result = [hold(false, false), hold(true, false), hold(false, false), hold(false, true), hold(false, false)];
    for (let rep = 0; rep < 5; rep++) {
      hold(true, true);
      result.push(hold(false, false));
    }
    updateTraceGateUI();
    return result;
  });
  expect(counts).toEqual([0, 0, 0, 0, 0, 1, 2, 3, 4, 5]);
  await expect(page.locator("#rep-count")).toHaveText("5 / 5");
  await page.click("#simulate-verify");
  await page.click("#sheet-primary");
  await expect(page.locator("#camera-title")).toHaveText("Triceps kickback");
  await expect(page.locator("#rep-count")).toHaveText("0 / 10");
});

test("all dataset items have a camera profile, valid demo and no horizontal overflow", async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const entries = await page.evaluate(() => trackedExercises.map(item => ({
    id: item.id, source: item.datasetId, movement: item.movement,
    valid: Boolean(item.title && item.setup && item.instruction && item.start && item.descend && item.finish &&
      exercisePoses[item.movement]?.length === 2 && validSteps([{ id: item.id, reps: 10 }])),
  })));
  expect(new Set(entries.map(entry => entry.source)).size).toBe(25);
  expect(entries.every(entry => entry.valid)).toBe(true);
  expect(await page.locator(".exercise-preview img").evaluateAll(images =>
    Promise.all(images.map(image => {
      image.loading = "eager";
      return image.decode().then(() => image.naturalWidth > 0);
    })))).toEqual(Array(31).fill(true));
  for (const entry of entries) {
    await expect(page.locator("[data-add=" + entry.id + "]")).toHaveCount(1);
    const response = await request.head(new URL("./assets/form/" + entry.id + ".mp4", page.url()).href);
    expect(response.ok(), entry.id).toBe(true);
  }
  expect(await page.locator("#exercise-catalog, #screen-builder").evaluateAll(nodes =>
    nodes.every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
});

test("prototype API round-trips every added exercise and rejects unsupported IDs", async ({ page, request }) => {
  const api = process.env.PRESSURE_TEST_API;
  test.skip(!api, "Requires a disposable Pressure API");
  expect(new URL(api).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  const steps = await page.evaluate(() => trackedExercises.map(({ id }) => ({ id, reps: 12 })));
  const endpoint = api + "/api/groups";
  const group_id = "catalog-" + Date.now();
  const post = steps => request.post(endpoint, {
    data: { group_id, name: "Catalogus", routine: { preset: "custom", name: "Nieuw", steps } },
  });
  for (let start = 0; start < steps.length; start += 12) {
    const chunk = steps.slice(start, start + 12);
    expect((await post(chunk)).ok()).toBe(true);
    const stored = await (await request.get(endpoint + "/" + group_id)).json();
    expect(stored.group.routine.steps).toEqual(chunk);
  }
  expect((await post([{ id: "unknown", reps: 12 }])).status()).toBe(422);
});

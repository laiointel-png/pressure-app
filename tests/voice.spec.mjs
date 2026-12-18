import { test, expect } from "@playwright/test";

const app = process.env.PRESSURE_TEST_SITE || "/";

async function openWorkout(page, supported = true) {
  await page.addInitScript(available => {
    window.spoken = [];
    window.cancellations = 0;
    Object.defineProperty(window, "speechSynthesis", { value: available ? {
      speak(message) {
        window.spoken.push(message.text);
        window.lastMessage = message;
      },
      cancel() {
        window.cancellations++;
        window.lastMessage?.onerror();
      },
    } : undefined });
    navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
  }, supported);
  await page.goto(app + "#onboard");
  await page.click("#skip-onboarding");
  await page.click("#open-camera");
}

test("coach waits for sustained loss, confirms recovery and only speaks registered counts", async ({ page }) => {
  await openWorkout(page);
  const button = page.locator("#voice-coach");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => window.spoken)).toEqual([]);
  await page.evaluate(() => {
    window.now = 0;
    performance.now = () => window.now;
    vision.requesting = false;
    vision.poseLandmarker = {};
  });
  await button.press("Space");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => window.lastMessage.lang)).toBe("nl-NL");
  const frame = (time, tracked, expected, count) => page.evaluate(values => {
    window.now = values.time;
    Object.assign(vision.counter, values.pose);
    updateTraceGateUI();
    return window.spoken;
  }, { time, pose: { tracked, expected, count } });
  const intro = "Air squat. 10 herhalingen.";
  expect(await frame(0, false, "start", 0)).toEqual([intro]);
  expect(await frame(1100, false, "start", 0)).toEqual([intro]);
  expect((await frame(3500, false, "start", 0)).at(-1)).toContain("schouders");
  expect(await frame(5500, false, "start", 0)).toHaveLength(2);
  await frame(6000, true, "bottom", 0);
  expect((await frame(6600, true, "bottom", 0)).at(-1)).toBe("Startpositie herkend.");
  expect((await frame(10700, true, "bottom", 0)).at(-1)).toContain("knieën");
  expect(await frame(10900, true, "return", 0)).toHaveLength(4);
  await expect(page.locator("#simulate-verify")).toBeDisabled();
  await frame(11500, true, "bottom", 1);
  expect((await frame(11600, true, "bottom", 1)).slice(4)).toEqual(["1"]);
  await frame(13000, true, "bottom", 10);
  expect((await frame(19000, true, "bottom", 10)).slice(5)).toEqual(["10! Doel gehaald. Tik op afronden."]);
  await expect(page.locator("#simulate-verify")).toBeEnabled();
  await page.click("#switch-exercise");
  expect((await frame(21000, true, "bottom", 1)).at(-1)).toBe("1");
  await button.click();
  expect((await frame(22200, true, "bottom", 2)).at(-1)).toBe("1");
  await expect(page.locator("#rep-count")).toHaveText("2 / 10");
});

test("coach cancels speech on pause, example, navigation and mute; preference survives reload", async ({ page }) => {
  await openWorkout(page);
  const button = page.locator("#voice-coach");
  await button.click();
  await page.click("#pause-trace");
  expect(await page.evaluate(() => window.cancellations)).toBe(1);
  await page.click("#pause-trace");
  await page.click("#camera-example");
  expect(await page.evaluate(() => window.cancellations)).toBe(2);
  await page.click("#sheet-primary");
  await page.click("#switch-exercise");
  await page.click("#back-home");
  expect(await page.evaluate(() => window.cancellations)).toBe(3);
  await page.reload();
  await page.click("#open-camera");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => window.spoken)).toHaveLength(1);
  await button.click();
  expect(await page.evaluate(() => window.cancellations)).toBe(1);
  await page.click("#back-home");
  await page.reload();
  await page.click("#open-camera");
  await expect(button).toHaveAttribute("aria-pressed", "false");
});

test("failed or unavailable speech never blocks the visual workout", async ({ page, browser }) => {
  await openWorkout(page);
  await page.click("#voice-coach");
  await page.evaluate(() => {
    window.lastMessage.onerror();
    vision.error = "Camera onderbroken. Tik op Opnieuw.";
    updateTraceGateUI();
  });
  await expect(page.locator("#voice-coach")).toHaveText("Geen spraak");
  await page.click("#voice-coach");
  expect(await page.evaluate(() => window.spoken.at(-1))).toContain("Camera onderbroken");
  const fallback = await browser.newPage({ baseURL: page.url(), viewport: { width: 320, height: 568 } });
  try {
    await openWorkout(fallback, false);
    await expect(fallback.locator("#voice-coach")).toBeDisabled();
    await expect(fallback.locator("#camera-feedback")).toContainText("cameratoegang");
    await expect(fallback.locator("#simulate-verify")).toBeDisabled();
    await expect(fallback.locator("#switch-exercise")).toBeInViewport();
  } finally {
    await fallback.close();
  }
});

import { test, expect } from "@playwright/test";

const app = process.env.PRESSURE_TEST_SITE || "/";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

async function openCamera(page, facingMode = "user") {
  await page.addInitScript(mode => {
    window.cameraTest = { requests: [], tracks: [], detections: 0, down: false };
    navigator.mediaDevices.getUserMedia = async constraints => {
      window.cameraTest.requests.push(structuredClone(constraints));
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 250;
      const context = canvas.getContext("2d");
      const stream = canvas.captureStream(24);
      const [track] = stream.getVideoTracks();
      const settings = track.getSettings();
      track.getSettings = () => ({ ...settings, facingMode: mode });
      window.cameraTest.tracks.push(track);
      const timer = setInterval(() => {
        if (!stream.active) return clearInterval(timer);
        context.fillRect(0, 0, 250, 250);
      }, 40);
      return stream;
    };
  }, facingMode);
  await page.goto(app + "#onboard");
  await page.fill("#onboard-name", "Tessa");
  await page.fill("#onboard-group-name", "Testteam");
  await page.click("#onboard-submit");
  await page.evaluate(() => {
    vision.poseLandmarker = {
      detectForVideo() {
        window.cameraTest.detections++;
        const pose = window.cameraTest.down
          ? [[120, 80], [95, 130], [145, 145], [120, 190]]
          : [[120, 40], [120, 100], [120, 145], [120, 190]];
        const points = Array.from({ length: 33 }, () => ({ visibility: 0 }));
        pose.forEach(([left, top], index) => {
          points[[11, 23, 25, 27][index]] = { x: left / 250, y: top / 250, visibility: 0.96 };
        });
        return { landmarks: [points] };
      },
    };
  });
  await page.click("#open-camera");
}

test("the first camera request requires the exact front camera without audio", async ({ page }) => {
  await openCamera(page);
  await expect.poll(() => page.evaluate(() => window.cameraTest.requests[0])).toMatchObject({
    video: { facingMode: { exact: "user" } },
    audio: false,
  });
});

test("a camera reported as environment is stopped before any frame can count", async ({ page }) => {
  await openCamera(page, "environment");
  await expect.poll(() => page.evaluate(() => {
    const { tracks } = window.cameraTest;
    return tracks.length > 0 && !vision.requesting && tracks.every(track => track.readyState === "ended");
  })).toBe(true);
  expect(await page.evaluate(() => window.cameraTest.detections)).toBe(0);
  await expect(page.locator("#camera-video")).not.toHaveClass(/is-live/);
  await expect(page.locator("#rep-count")).toHaveText("0 / 10");
  await expect(page.locator("#simulate-verify")).toBeDisabled();
});

test("returning from a hidden tab discards a half squat but counts the next full squat", async ({ page }) => {
  await openCamera(page);
  const expectPhase = phase => expect.poll(() => page.evaluate(() => vision.counter.expected)).toBe(phase);
  const descend = async () => {
    await expectPhase("bottom");
    await page.evaluate(() => { window.cameraTest.down = true; });
    await expectPhase("return");
    await expect.poll(() => page.evaluate(() => performance.now() - vision.counter.departure)).toBeGreaterThan(450);
  };
  await descend();
  await page.evaluate(() => {
    for (const hidden of [true, false]) {
      Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
      Object.defineProperty(document, "visibilityState", { configurable: true, value: hidden ? "hidden" : "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    window.cameraTest.down = false;
  });
  if (await page.locator("#screen-home").isVisible()) await page.click("#open-camera");
  await expectPhase("bottom");
  await expect(page.locator("#rep-count")).toHaveText("0 / 10");
  await descend();
  await page.evaluate(() => { window.cameraTest.down = false; });
  await expect(page.locator("#rep-count")).toHaveText("1 / 10");
});

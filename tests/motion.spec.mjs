import { test, expect } from "@playwright/test";

const poses = {
  squat: [
    [[120, 40], [120, 100], [120, 145], [120, 190]],
    [[120, 80], [95, 130], [145, 145], [120, 190]],
  ],
  hinge: [
    [[120, 40], [120, 100], [120, 145], [120, 190]],
    [[145, 90], [90, 110], [125, 145], [120, 190]],
  ],
  pushup: [
    [[175, 120], [130, 140], [80, 155], [40, 170], [175, 150], [175, 185]],
    [[205, 155], [140, 160], [80, 165], [40, 170], [175, 155], [175, 185]],
  ],
  lunge: [
    [[120, 40], [120, 100], [120, 145], [120, 190], [115, 145], [110, 190]],
    [[130, 80], [125, 135], [175, 140], [175, 190], [105, 182], [65, 175]],
  ],
};

function landmarks(movement, down, aspect = 1) {
  const points = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  const indices = [11, 23, 25, 27, ...(movement === "pushup" ? [13, 15] : [26, 28])];
  poses[movement][Number(down)].forEach(([left, top], index) => {
    points[indices[index]] = { x: left / (250 * aspect), y: top / 250, visibility: 0.96 };
  });
  points[12] = points[11];
  points[24] = points[23];
  return points;
}

test.beforeEach(async ({ page }) => {
  await page.goto("/#onboard");
  await page.fill("#onboard-name", "Tessa");
  await page.fill("#onboard-group-name", "Testteam");
  await page.click("#onboard-submit");
});

test("only complete cycles count, including after signal loss and pause", async ({ page }) => {
  for (const movement of Object.keys(poses)) {
    const aspect = 16 / 9;
    const counts = await page.evaluate(({ movement, up, down, aspect }) => {
      const counter = new RepCounter();
      let time = 0;
      function hold(points, frames = 5) {
        for (let frame = 0; frame < frames; frame++) {
          counter.observe(movement, points, aspect, time);
          time += 90;
        }
        return counter.count;
      }
      const hidden = down.map(point => ({ ...point, visibility: 0.2 }));
      const result = [hold(down), hold(up, 120), hold(down, 1), hold(up)];
      hold(down);
      hold(hidden, 10);
      result.push(hold(up));
      hold(down);
      counter.interrupt();
      result.push(hold(up), hold(down), hold(up), hold(up), hold(down), hold(up));
      return result;
    }, { movement, up: landmarks(movement, false, aspect), down: landmarks(movement, true, aspect), aspect });
    expect(counts, movement).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2]);
  }
});

test("all four examples work without camera access and respect reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 568 });
  const panels = new Set();
  for (const selector of ["#home-example", ...[1, 2, 3].map(index => `[data-exercise-index="${index}"]`)]) {
    const trigger = page.locator(selector);
    await trigger.click();
    const animation = page.locator("#movement-example svg");
    await expect(animation).toBeVisible();
    expect(await animation.evaluate(element => element.animationsPaused())).toBe(true);
    panels.add(await animation.innerHTML());
    await page.getByRole("button", { name: "Voorbeeld afspelen" }).click();
    expect(await animation.evaluate(element => element.animationsPaused())).toBe(false);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  }
  expect(panels.size).toBe(4);
  await expect(page.locator("#hero-check-count")).toHaveText("0/4");
});

test("permission denial never earns credit and retry requests camera again", async ({ page }) => {
  await page.evaluate(() => {
    window.requests = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.requests++;
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await page.click("#open-camera");
  await expect(page.locator("#camera-feedback")).toContainText("cameratoegang");
  await page.click("#switch-exercise");
  await expect.poll(() => page.evaluate(() => window.requests)).toBe(2);
  await expect(page.locator("#simulate-verify")).toBeDisabled();
  await expect(page.locator("#rep-count")).toContainText("0 / 3");
});

test("no model means no credit even with a video stream", async ({ page }) => {
  await page.route("**/vision_bundle.mjs", route => route.abort());
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => document.createElement("canvas").captureStream(10);
  });
  await page.click("#open-camera");
  await expect(page.locator("#camera-feedback")).toContainText("Herkenning niet geladen");
  await expect(page.locator("#simulate-verify")).toBeDisabled();
  await page.click("#camera-example");
  await expect(page.locator("#movement-example")).toBeVisible();
});

test("camera counts each exercise, pauses for examples and saves completed steps", async ({ page }) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 250;
      const context = canvas.getContext("2d");
      const stream = canvas.captureStream(24);
      const timer = setInterval(() => {
        if (!stream.active) clearInterval(timer);
        context.fillRect(0, 0, 250, 250);
      }, 40);
      return stream;
    };
    window.points = [];
    vision.poseLandmarker = { detectForVideo: () => ({ landmarks: [window.points] }) };
  });
  await page.click("#open-camera");
  for (const [index, movement] of Object.keys(poses).entries()) {
    const setPose = down => page.evaluate(points => { window.points = points; }, landmarks(movement, down));
    const expectPhase = phase => expect.poll(() => page.evaluate(() => vision.counter.expected)).toBe(phase);
    const accept = page.locator("#simulate-verify");
    await setPose(false);
    await expectPhase("bottom");
    if (!index) {
      await page.click("#camera-example");
      await setPose(true);
      await page.click("#sheet-primary");
      await expectPhase("start");
      await setPose(false);
      await expectPhase("bottom");
    }
    for (let count = 1; count <= 3; count++) {
      await expect(accept).toBeDisabled();
      await setPose(true);
      await expectPhase("return");
      await expect.poll(() => page.evaluate(() => performance.now() - vision.counter.started)).toBeGreaterThan(450);
      await setPose(false);
      await expect(page.locator("#rep-count")).toContainText(`${count} / 3`);
      if (count === 1 && index === 0) {
        await page.click("#pause-trace");
        await expectPhase("start");
        await page.click("#pause-trace");
        await expectPhase("bottom");
        await expect(page.locator("#rep-count")).toContainText("1 / 3");
      }
    }
    await accept.click();
    if (index < 3) {
      await expect(page.locator("#hero-check-count")).toHaveText(`${index + 1}/4`);
      await page.click("#sheet-primary");
    }
  }
  await expect(page.locator("#screen-success")).toBeVisible();
  await page.goto("/#home");
  await page.reload();
  await expect(page.locator("#hero-check-count")).toHaveText("4/4");
});

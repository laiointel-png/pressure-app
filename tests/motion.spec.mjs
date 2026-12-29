import { test, expect } from "@playwright/test";

const app = process.env.PRESSURE_TEST_SITE || "/";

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
  await page.goto(app + "#onboard");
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

test("a fast squat gets a spoken correction, then the next full squat counts once", async ({ page }) => {
  await page.evaluate(() => {
    window.spoken = [];
    window.speechSynthesis.speak = message => window.spoken.push(message.text);
    window.speechSynthesis.cancel = () => {};
    navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
  });
  await page.click("#open-camera");
  await page.click("#voice-coach");
  const result = await page.evaluate(({ up, down }) => {
    vision.requesting = false;
    vision.poseLandmarker = {};
    let time = performance.now();
    function hold(points, frames) {
      for (let frame = 0; frame < frames; frame++) {
        vision.counter.observe("squat", points, 1, time);
        updateTraceGateUI();
        time += 80;
      }
    }
    hold(up, 2);
    hold(down, 2);
    hold(up, 5);
    const rejected = vision.counter.count;
    hold(down, 5);
    hold(up, 5);
    return { rejected, spoken: window.spoken };
  }, { up: landmarks("squat", false), down: landmarks("squat", true) });
  expect(result.rejected).toBe(0);
  expect(result.spoken.slice(1)).toEqual(["Niet geteld. Beweeg iets langzamer.", "1"]);
  await expect(page.locator("#rep-count")).toHaveText("1 / 10");
});

test("front squat uses hip drop and knee compression even when ankles leave the frame", async ({ page }) => {
  const result = await page.evaluate(() => {
    const counter = new RepCounter();
    let time = 0;
    function pose(shoulder, hip, knee, ankle, frames = 5) {
      const points = [];
      points[11] = { x: 0.39, y: shoulder, visibility: 0.94 };
      points[23] = { x: 0.4, y: hip, visibility: 0.95 };
      points[25] = { x: 0.43, y: knee, visibility: 0.48 };
      if (ankle) points[27] = { x: 0.43, y: ankle, visibility: 0.9 };
      for (let frame = 0; frame < frames; frame++) {
        counter.observe("squat", points, 9 / 16, time);
        time += 85;
      }
      return counter.count;
    }
    const stand = () => pose(0.36, 0.52, 0.64, 0.73);
    const counts = [stand()];
    pose(0.46, 0.62, 0.74, 0.83);
    counts.push(stand());
    pose(0.36, 0.52, 0.58);
    counts.push(stand());
    pose(0.41, 0.55, 0.65, 0.73);
    counts.push(stand());
    pose(0.52, 0.63, 0.68, 0.74);
    counts.push(stand());
    pose(0.53, 0.64, 0.69);
    pose(0.57, 0.7, 1.03, undefined, 10);
    counts.push(stand());
    pose(0.53, 0.64, 0.69);
    pose(0.57, 0.7, 1.03, undefined, 16);
    counts.push(stand());
    return counts;
  });
  expect(result).toEqual([0, 0, 0, 0, 1, 2, 2]);
});

test("isolated elbow or knee bends, rotating the phone and incomplete returns cannot finish a rep", async ({ page }) => {
  for (const movement of Object.keys(poses)) {
    const counts = await page.evaluate(({ movement, top, bottom }) => {
      const counter = new RepCounter();
      let now = 0;
      function hold(points, aspect = 1) {
        for (let frame = 0; frame < 8; frame++) {
          counter.observe(movement, points, aspect, now);
          now += 80;
        }
        return counter.count;
      }
      const partial = structuredClone(bottom);
      for (const joint of [11, 12, 23, 24]) partial[joint] = top[joint];
      hold(top);
      hold(partial);
      const isolated = hold(top);
      hold(bottom);
      hold(top, 1.77);
      const rotated = hold(top);
      hold(bottom);
      hold(bottom);
      return [isolated, rotated, counter.count, hold(top), hold(top)];
    }, { movement, top: landmarks(movement, false), bottom: landmarks(movement, true) });
    expect(counts, movement).toEqual([0, 0, 0, 1, 1]);
  }
});

test("brief wrist noise and lost knee landmarks do not invent or permanently block reps", async ({ page }) => {
  const result = await page.evaluate(({ top, bottom, lunge, squat, standing }) => {
    let time = 0;
    const counter = new RepCounter();
    function hold(movement, points, frames = 7) {
      for (let frame = 0; frame < frames; frame++) {
        counter.observe(movement, points, 1, time);
        time += 80;
      }
      return counter.count;
    }
    hold("pushup", top);
    const noisy = structuredClone(top);
    noisy[15].y = 0.8;
    hold("pushup", noisy, 2);
    hold("pushup", bottom);
    const first = hold("pushup", top);
    hold("squat", standing);
    hold("squat", lunge);
    lunge[26].visibility = 0.1;
    hold("squat", lunge, 2);
    const second = hold("squat", standing);
    squat[15] = { x: 0.48, y: 0.62, visibility: 1 };
    hold("squat", squat);
    return [first, second, hold("squat", standing)];
  }, {
    top: landmarks("pushup", false), bottom: landmarks("pushup", true), lunge: landmarks("lunge", true),
    squat: landmarks("squat", true), standing: landmarks("squat", false),
  });
  expect(result).toEqual([1, 1, 2]);
});

test("six examples play without camera access and respect reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 568 });
  const video = page.locator("#movement-example video");
  for (const [index, clip] of [[0, "squat"], [1, "hinge"], [2, "pushup"], [3, "lunge"], [0, "air"], [2, "morning"]]) {
    if (clip === "air") {
      await page.evaluate(() => {
        state.group.routine = templateRoutine(routineTemplates.find(item => item.id === "home"));
        updateHome();
      });
    }
    const trigger = page.locator(index ? `[data-exercise-index="${index}"]` : "#home-example");
    const side = page.waitForRequest("**/form/" + clip + "-side.mp4");
    await trigger.click();
    await side;
    await expect(video).toBeVisible();
    await expect(video).toHaveJSProperty("paused", true);
    await page.getByRole("button", { name: /Halve snelheid/ }).click();
    const seek = page.getByRole("slider", { name: "Positie in de beweging" });
    await seek.fill("50");
    const midpoint = clip === "lunge" ? 3.2 : 1.6;
    await expect(video).toHaveJSProperty("currentTime", midpoint);
    const source = await video.getAttribute("src");
    const angle = page.waitForRequest("**/form/" + clip + "-angle.mp4");
    await page.getByRole("button", { name: "Schuin aanzicht" }).click();
    await angle;
    await expect(video).not.toHaveAttribute("src", source);
    await expect(video).toHaveJSProperty("currentTime", midpoint);
    await expect(video).toHaveJSProperty("playbackRate", 0.5);
    await expect(video).toHaveJSProperty("paused", true);
    await page.getByRole("button", { name: "Voorbeeld afspelen" }).click();
    await expect.poll(() => video.evaluate(element => element.currentTime)).toBeGreaterThan(midpoint);
    await seek.press("ArrowRight");
    await expect(video).toHaveJSProperty("paused", true);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(video).toHaveCount(0);
  }
  await expect(page.locator("#hero-check-count")).toHaveText("0/4");
});

test("examples fall back to a controllable SVG when video is unavailable", async ({ page }) => {
  await page.route("**/form/*.mp4", route => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.click("#home-example");
  const animation = page.locator("#movement-example svg");
  await expect(animation).toBeVisible();
  await expect(page.locator(".form-angle")).toBeHidden();
  expect(await animation.evaluate(element => element.animationsPaused())).toBe(true);
  await page.getByRole("button", { name: "Voorbeeld afspelen" }).click();
  expect(await animation.evaluate(element => element.animationsPaused())).toBe(false);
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
  await expect(page.locator("#rep-count")).toContainText("0 / 10");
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
  test.setTimeout(120_000);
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
    await expect(page.locator("#camera-record-label")).toHaveText("Omlaag");
    await expect(page.locator("#tempo-phase")).toContainText("Startpositie");
    if (!index) {
      await page.click("#camera-example");
      await setPose(true);
      await page.click("#sheet-primary");
      await expectPhase("start");
      await setPose(false);
      await expectPhase("bottom");
    }
    for (let count = 1; count <= 10; count++) {
      await expect(accept).toBeDisabled();
      await setPose(true);
      await expectPhase("return");
      await expect(page.locator("#camera-record-label")).toHaveText("Omhoog");
      await expect(page.locator("#tempo-phase")).toContainText("Omhoog");
      await expect.poll(() => page.evaluate(() => performance.now() - vision.counter.departure)).toBeGreaterThan(450);
      await setPose(false);
      await expect(page.locator("#rep-count")).toContainText(`${count} / 10`);
      if (count === 1 && index === 0) {
        await page.click("#pause-trace");
        await expectPhase("start");
        await page.click("#pause-trace");
        await expectPhase("bottom");
        await expect(page.locator("#rep-count")).toContainText("1 / 10");
      }
    }
    await expect(page.locator("#camera-record-label")).toHaveText("Doel gehaald");
    await accept.click();
    if (index < 3) {
      await expect(page.locator("#hero-check-count")).toHaveText(`${index + 1}/4`);
      await page.click("#sheet-primary");
    }
  }
  await expect(page.locator("#screen-success")).toBeVisible();
  await expect(page.locator("#success-copy")).toContainText("inclusief pauzes");
  const finish = await page.evaluate(() => myFinish());
  expect(finish.durationMs).toBeGreaterThan(40 * 450);
  await page.click("#coach-result");
  const coach = page.locator("#coach-panel");
  await expect(coach).toContainText("40 reps");
  await expect(coach.locator(".coach-done")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await page.goto(app + "#home");
  await page.reload();
  await expect(page.locator("#hero-check-count")).toHaveText("4/4");
  expect(await page.evaluate(() => myFinish())).toEqual(finish);
  await page.click("#coach-home");
  await expect(coach).toContainText("40 reps");
  await coach.getByText("Workout maken").click();
  await expect(coach).toContainText("vanaf morgen");
});

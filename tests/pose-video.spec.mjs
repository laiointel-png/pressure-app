import { test, expect } from "@playwright/test";
import { join } from "node:path";

test.beforeEach(async ({ page }) => {
  test.skip(!process.env.PRESSURE_VIDEO_TEST, "Uses the real MediaPipe WASM and hosted model");
  test.setTimeout(360_000);
  await page.goto((process.env.PRESSURE_TEST_SITE || "/") + "#onboard");
  await page.click("#skip-onboarding");
  expect(await page.evaluate(async () => Boolean(await ensurePoseLandmarker()))).toBe(true);
});

async function replay(page, clip, catalog = false, recording = false) {
  return page.evaluate(async ({ clip, catalog, recording }) => {
    const video = document.createElement("video");
    video.muted = true;
    const response = await fetch(recording ? "./qa-recording.mp4" : "./assets/form/" + clip + ".mp4");
    if (!response.ok) throw new Error("Missing clip: " + clip);
    const source = URL.createObjectURL(await response.blob());
    try {
      video.src = source;
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = reject;
      });
      const types = catalog ? [...new Set(trackedExercises.map(exercise => exercise.movement))]
        : ["squat", "hinge", "pushup", "lunge"];
      const movement = exerciseById.get(clip)?.movement;
      const detector = new RepCounter();
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      const aspect = canvas.width / canvas.height;
      window.sampleClock = (window.sampleClock || 0) + 2000;
      if (catalog) {
        vision.poseLandmarker.close();
        vision.poseLandmarker = null;
        await ensurePoseLandmarker();
        vision.poseLandmarker.detectForVideo(canvas, window.sampleClock);
      }
      const samples = [];
      const length = Math.round(video.duration * 12.5);
      const end = recording ? length : length + 7;
      for (let frame = catalog ? -6 : 0; frame < end; frame++) {
        await new Promise(resolve => {
          video.onseeked = resolve;
          video.currentTime = (Math.max(0, frame) * 0.08 + 0.001) % video.duration;
        });
        if (!recording) context.drawImage(video, 0, 0);
        window.sampleClock += 80;
        const points = detector.detectPose(vision.poseLandmarker, recording ? video : canvas, movement, window.sampleClock);
        if (frame >= 0) samples.push(points);
      }
      function events(type, frames, ratio = aspect) {
        const counter = new RepCounter();
        const times = [];
        frames.forEach((points, index) => {
          const previous = counter.count;
          if (points === null) counter.interrupt();
          else counter.observe(type, points, ratio, 80 * (index + 1));
          if (counter.count > previous) times.push(index * 0.08);
        });
        return times;
      }
      if (recording) return events(movement, samples);
      const count = (...args) => events(...args).length;
      const counts = Object.fromEntries(types.map(type => [type, count(type, samples)]));
      if (!catalog) return counts;
      const period = movement === "lunge" ? length / 2 : length;
      const partial = samples.slice(0, period / 4 + 1);
      const first = samples.slice(0, period + 5);
      const middle = Math.floor(period / 2);
      const portrait = 9 / 16;
      const mirrored = samples.map(frame => frame.map(point => ({
        ...point, x: 0.5 - (point.x - 0.5) * 0.7, y: 0.5 + (point.y - 0.5) * 0.7 * portrait / aspect, z: point.z * 0.7,
      })));
      return {
        counts: Object.fromEntries(Object.entries(counts).filter(([, reps]) => reps)),
        mirrored: count(movement, mirrored, portrait),
        repeated: count(movement, [...samples.slice(0, length), ...samples.slice(0, length), ...samples]),
        still: count(movement, Array(40).fill(samples[0])),
        partial: count(movement, [...partial, ...partial.reverse()]),
        paused: count(movement, [...first.slice(0, middle), null, ...first.slice(middle)]),
        lost: count(movement, [...first.slice(0, middle), ...Array(12).fill([]), ...first.slice(middle)]),
      };
    } finally {
      URL.revokeObjectURL(source);
    }
  }, { clip, catalog, recording });
}

function verifyRecordings(directory, recordings) {
  test.skip(!directory || Boolean(process.env.PRESSURE_TEST_SITE), "Local silent 12.5 fps MP4 files only");
  for (const [videoId, exercise, expected] of recordings) {
    test(`${exercise} returns to start once per rep (${videoId})`, async ({ page }) => {
      const url = new URL("./qa-recording.mp4", page.url());
      await page.route(url.href, route => route.fulfill({
        path: join(directory, videoId + ".mp4"), contentType: "video/mp4",
      }));
      const times = await replay(page, exercise, false, true);
      expect(times).toHaveLength(expected.length);
      times.forEach((time, index) => {
        expect(Math.abs(time - expected[index]), "Rep " + (index + 1)).toBeLessThan(0.55);
      });
    });
  }
}

test.describe("Goulart / wger real recordings (CC BY-SA 4.0)", () => {
  verifyRecordings(process.env.PRESSURE_HUMAN_DIR, [
    [224, "curl", [3.2, 5.6, 7.6, 10]],
    [227, "hammer", [2.8, 4.8, 7.2, 9.2]],
    [98, "row", [2, 3.6, 5.6, 7.2, 9.2, 11.2, 12.8, 14.8, 16.4]],
    [80, "front", [2, 4, 6, 8]],
    [170, "front", [2, 4, 6.4, 8.4, 10.4]],
    [111, "press", [2.4, 3.6, 5.2, 7.2, 8.8, 10.8]],
    [112, "press", [1.2, 3.2, 4.8, 6.8]],
    [194, "bench", [4.4, 7.6, 10.8]],
    [208, "dblunge", [3.6, 6.4, 8.8, 11.6, 14.4, 17.6]],
    [83, "bench", []],
    [84, "bench", [3.6, 7.2, 10.4, 14]],
    [94, "row", [1.6, 2.8, 4, 5.2, 6.4, 7.6, 9.2, 10.4]],
    [113, "press", [1.6, 3.2, 4.4, 6, 7.6, 9.2, 10.8, 12]],
    [114, "press", [3.2, 4.8, 6.4]],
    [117, "press", [3.2, 4.4, 5.6, 7.2, 8.3]],
    [119, "press", [5.2, 7.6, 10]],
    [120, "press", [2, 3.2, 4.8, 6.4, 8, 9.2, 10.8]],
    [121, "front", [2.4, 4.8, 6.8, 9.2]],
    [127, "upright", [4, 6, 8.4, 10.8, 13.2]],
    [128, "upright", [1.6, 3.6, 5.2, 7.2, 9.2]],
    [131, "curl", [2, 4, 6, 7.6, 9.2, 11.2]],
    [180, "hinge", [3.2, 7.6, 12.8]],
    [181, "hinge", [4.4, 8.8, 13.2, 17.6]],
    [184, "lateral", [2, 4, 5.6, 7.6, 9.2, 10.8, 12.8, 14.4, 16.4, 18]],
    [189, "press", [4.4, 6.4, 8.8, 11.2, 13.6, 16.8, 19.2, 22]],
    [195, "bench", [3.6, 6.8, 10.8, 16.4, 18.8, 23.6, 29.2]],
    [196, "bench", [2.8, 5.6, 8.8, 11.6, 15.2, 18.8, 23.2]],
    [197, "bench", [4, 7.2, 10.4]],
    [207, "dblunge", [2.8, 4.8, 7.2, 9.6, 11.6, 14.4, 16.8]],
    [225, "curl", [2.4, 4.4, 6.4, 8.4, 10.4, 12.2]],
    [249, "kickback", [1.6, 3.6, 6, 8.4]],
    [250, "kickback", [2.8, 5.2, 7.6, 9.6, 12]],
  ]);
});

test.describe("Field footage and synchronized camera angles", () => {
  verifyRecordings(process.env.PRESSURE_FIELD_DIR, [
    ["jack", "jack", [1, 1.8, 2.6, 11.6, 12.4, 13.2, 24.2, 25, 26, 35.2, 36, 36.8]],
    ["db", "dbsquat", [29.2, 32.4, 35.6, 39.2]],
    ...["A", "B"].flatMap(view => [
      ["dpress" + view, "press", [6.8, 9.6, 12.8]],
      ["drow" + view, "row", [8.4, 10.4, 12]],
    ]),
  ]);
});

test("MediaPipe detects the full movement in each buffered example, not the other three movements", async ({ page }) => {
  for (const clip of ["air", "squat", "hinge", "morning", "pushup", "lunge"]) {
    for (const angle of ["side", "angle"]) {
      const counts = await replay(page, clip + "-" + angle);
      const movement = { air: "squat", morning: "hinge" }[clip] || clip;
      expect.soft(counts, clip + "-" + angle).toEqual({
        squat: 0, hinge: 0, lunge: 0, pushup: 0, [movement]: movement === "lunge" ? 2 : 1,
      });
    }
  }
});

test("MediaPipe recognizes each new exercise and rejects partial, static and interrupted reps", async ({ page }) => {
  const clips = await page.evaluate(() => trackedExercises.map(({ id, movement }) => ({ id, movement })));
  expect(clips).toHaveLength(25);
  for (const { id, movement } of clips) {
    await test.step(id, async () => {
      const result = await replay(page, id, true);
      const expected = movement === "lunge" ? 2 : 1;
      expect.soft(result, id).toEqual({
        counts: { [movement]: expected }, mirrored: expected, repeated: expected * 3,
        still: 0, partial: 0, paused: 0, lost: 0,
      });
    });
  }
});

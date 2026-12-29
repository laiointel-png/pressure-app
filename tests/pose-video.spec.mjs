import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  test.skip(!process.env.PRESSURE_VIDEO_TEST, "Uses the real MediaPipe WASM and hosted model");
  test.setTimeout(360_000);
  await page.goto((process.env.PRESSURE_TEST_SITE || "/") + "#onboard");
  await page.click("#skip-onboarding");
  expect(await page.evaluate(async () => Boolean(await ensurePoseLandmarker()))).toBe(true);
});

async function replay(page, clip, catalog = false) {
  return page.evaluate(async ({ clip, catalog }) => {
    const video = document.createElement("video");
    video.muted = true;
    const response = await fetch("./assets/form/" + clip + ".mp4");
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
      for (let frame = catalog ? -6 : 0; frame < length + 7; frame++) {
        await new Promise(resolve => {
          video.onseeked = resolve;
          video.currentTime = (Math.max(0, frame) * 0.08 + 0.001) % video.duration;
        });
        context.drawImage(video, 0, 0);
        window.sampleClock += 80;
        const pose = vision.poseLandmarker.detectForVideo(canvas, window.sampleClock);
        if (frame >= 0) samples.push(pose.landmarks[0] || []);
      }
      function count(type, frames, ratio = aspect) {
        const counter = new RepCounter();
        frames.forEach((points, index) => {
          if (points === null) counter.interrupt();
          else counter.observe(type, points, ratio, 80 * (index + 1));
        });
        return counter.count;
      }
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
  }, { clip, catalog });
}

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

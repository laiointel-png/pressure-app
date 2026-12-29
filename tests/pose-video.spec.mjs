import { test, expect } from "@playwright/test";

test("MediaPipe detects the full movement in each buffered example, not the other three movements", async ({ page }) => {
  test.skip(!process.env.PRESSURE_VIDEO_TEST, "Uses the real MediaPipe WASM and hosted model");
  test.setTimeout(240_000);
  await page.goto((process.env.PRESSURE_TEST_SITE || "/") + "#onboard");
  await page.click("#skip-onboarding");
  expect(await page.evaluate(async () => Boolean(await ensurePoseLandmarker()))).toBe(true);
  for (const clip of ["air", "squat", "hinge", "morning", "pushup", "lunge"]) {
    for (const angle of ["side", "angle"]) {
      const counts = await page.evaluate(async ({ clip, angle }) => {
        const video = document.createElement("video");
        video.muted = true;
        const response = await fetch("./assets/form/" + clip + "-" + angle + ".mp4");
        const source = URL.createObjectURL(await response.blob());
        try {
          video.src = source;
          await new Promise((resolve, reject) => {
            video.onloadeddata = resolve;
            video.onerror = reject;
          });
          const counters = Object.fromEntries(["squat", "hinge", "pushup", "lunge"].map(key => [key, new RepCounter()]));
          window.sampleClock = (window.sampleClock || 0) + 2000;
          const canvas = document.createElement("canvas");
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const context = canvas.getContext("2d");
          for (let frame = 0; frame < Math.round(video.duration * 12.5) + 7; frame++) {
            await new Promise(resolve => {
              video.onseeked = resolve;
              video.currentTime = (frame * 0.08 + 0.001) % video.duration;
            });
            context.drawImage(video, 0, 0);
            window.sampleClock += 80;
            const pose = vision.poseLandmarker.detectForVideo(canvas, window.sampleClock);
            for (const [type, counter] of Object.entries(counters)) {
              counter.observe(type, pose.landmarks[0] || [], canvas.width / canvas.height, window.sampleClock);
            }
          }
          return Object.fromEntries(Object.entries(counters).map(([type, counter]) => [type, counter.count]));
        } finally {
          URL.revokeObjectURL(source);
        }
      }, { clip, angle });
      const movement = { air: "squat", morning: "hinge" }[clip] || clip;
      expect.soft(counts, clip + "-" + angle).toEqual({
        squat: 0, hinge: 0, lunge: 0, pushup: 0, [movement]: movement === "lunge" ? 2 : 1,
      });
    }
  }
});

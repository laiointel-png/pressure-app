# Camera and repetition checks

Use a local build with Chrome or Chromium that can decode H.264. Run `npm run serve` in one terminal. From the project root in another:

```sh
PRESSURE_VIDEO_TEST=1 PRESSURE_HUMAN_DIR=/path/to/wger PRESSURE_FIELD_DIR=/path/to/field \
  npx playwright test tests/pose-video.spec.mjs
```

With only `PRESSURE_VIDEO_TEST`, the suite uses the bundled examples. Each optional directory enables a separate set of tests. Playwright intercepts a local video request and reads the fixture from disk. Do not serve private clips from the application directory, commit them or use a remote test site. MediaPipe's runtime and model require network access.

## Optional recordings

- `PRESSURE_HUMAN_DIR`: [wger video API](https://wger.de/api/v2/video/?limit=500), Goulart, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Use the video IDs in `pose-video.spec.mjs`, not exercise IDs. Save each as `<video ID>.mp4`.
- `PRESSURE_FIELD_DIR`: `jack.mp4` from [Jumping jacks and burpees](https://commons.wikimedia.org/wiki/File:Jumping_jacks_and_burpees.webm) and `db.mp4` from [Dumbbell squat](https://www.dvidshub.net/video/549336/dumbbell-squat). Include the transitions between exercises and the setup with the weights.
- In the same field directory, use both synchronized views from [Dumbbell shoulder press](https://www.dvidshub.net/video/636933/dumbbell-shoulder-press) and [Dumbbell bent-over rows](https://www.dvidshub.net/video/636921/dumbbell-bent-over-rows). From the 1024×576 version save the upper and lower angles as `dpressA.mp4`, `dpressB.mp4`, `drowA.mp4` and `drowB.mp4`.

Prepare silent 12.5 fps inputs, starting at time zero with no cuts. For the two synchronized sources, replace the scale filter chain with `crop=iw/2:ih/2:iw/4:0,fps=25/2` (A) or `crop=iw/2:ih/2:iw/4:ih/2,fps=25/2` (B).

```sh
ffmpeg -i "$SOURCE" -map 0:v:0 -an \
  -vf "fps=25/2,scale=720:720:force_original_aspect_ratio=decrease:force_divisible_by=2" \
  -c:v libx264 -preset veryfast -crf 17 -g 1 -pix_fmt yuv420p -movflags +faststart "$OUTPUT"
```

## Interpretation

These are development regressions for a selected exercise. Check both the number of completed cycles and each return time; a missed rep and a duplicate can otherwise cancel out. Clips that start or end mid-cycle may omit a rep. Fixed-step replay does not validate scheduling, camera permissions, body framing, identity, weight or equipment. Also test real-time playback, then compare against a human count on physical phones. Include a half rep, a pause, a bystander and leaving the frame. Check that the front camera stops on exit. Do not treat motion counts alone as evidence for penalties or payments.

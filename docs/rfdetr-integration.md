# Vision Integration

The mobile app uses a pose-first camera intelligence layer for body tracking, movement analysis, and trace gating. RF-DETR remains an optional backend-enhanced path.

## Primary flow

`script.js` first tries to load the browser pose stack:

- `@mediapipe/tasks-vision`
- `PoseLandmarker`
- `pose_landmarker_lite.task`

When the model loads, the app reads full-body landmarks from the front camera and uses them to drive:

- skeleton overlay rendering
- squat depth based on the knee angle or a drop in hip height combined with a shorter vertical hip-to-knee distance relative to the standing pose. This supports frontal views and does not require visible ankles.
- hip angles for Romanian deadlifts, elbow angles for push-ups and knee angles plus stride for lunges
- start → bend → return tracking with a minimum dwell at both positions, a minimum cycle time and a reset on tracking loss
- progress towards three repetitions per exercise, followed by explicit confirmation

Pausing or opening an example discards the incomplete movement. Only completed exercises persist after leaving the camera. Each lunge counts one step. The counter estimates movement, not form, equipment use or identity.

## Optional RF-DETR path

The previous RF-DETR adapter remains available for remote backend detection if you want to keep a server-based fallback.

## How the app uses it

`script.js` checks for a detection endpoint in:

```js
window.PRESSURE_VISION_ENDPOINT
```

or:

```js
localStorage.setItem("pressureVisionEndpoint", "http://localhost:8000/api/rfdetr/detect")
```

There is no automatic localhost endpoint. Only when pose initialization fails and an endpoint is explicitly configured, the camera screen captures a 384x384 JPEG frame and sends:

```json
{
  "image": "data:image/jpeg;base64,...",
  "exercise": "Push-up",
  "confidence": 0.45
}
```

The endpoint should respond with:

```json
{
  "detections": [
    {
      "label": "person",
      "confidence": 0.96,
      "box": { "x": 0.28, "y": 0.18, "width": 0.45, "height": 0.68 }
    }
  ]
}
```

Box values can be normalized `0..1` or pixel values. The frontend normalizes both.

## Why this is split

RF-DETR is distributed as a Python package (`pip install rfdetr`) and through Roboflow's `inference` Python library. The static frontend cannot run the Python model directly. The production architecture should be:

```text
Phone camera -> frontend frame capture -> RF-DETR API -> detections -> trace UI / anti-cheat logic
```

The local FastAPI example caches RF-DETR weights outside the repository at `~/.cache/pressure-rfdetr/`.

## Missing tracking

Without camera access or pose landmarks, no repetition is credited. Remote boxes cannot unlock completion. Check camera permissions and network access to the model, then tap Opnieuw to retry. Local animated examples work without camera access.

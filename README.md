# Pressure

Mobile-first accountability app where friends keep each other consistent through live camera checks, streaks, commitment fees, and group pressure.

Live preview: https://laiointel-png.github.io/pressure-app/

## Current MVP direction

- Basic-Fit-inspired orange/black/white mobile UI
- Working Today, Group, Check, Rank, Profile, Payment Model, and Create Group screens
- Onboarding flow with persisted user + group config (localStorage)
- On-device repetition counting with MediaPipe body landmarks and animated exercise examples
- Optional RF-DETR remote detection adapter for bounding boxes only
- Payment-safe beta model: subscription + platform miss fee, no cash pot, no wallet, no winner payout
- Group creation form, payment model choices, setup simulation, and transparent fee ledger

## Training together

Group invitations show the team and daily agreement before signup. The group card
can share a challenge in chat without any server. Online members, movement-triggered
alerts and opt-in Web Push use the [separate single-group service](backend/presence/README.md).
GitHub Pages hosts only the client. Before the full Playwright suite run
`npm ci`, `npm ci --prefix backend/presence` and `npm ci --prefix coach --ignore-scripts`.

## Preview locally

```bash
npm ci --prefix coach --ignore-scripts
npm run serve
```

Open `http://localhost:5173`.

## Pressure Intelligence

The onboarding planner, Today coach and finish analysis lazy-load a local bundle built with [OpenUI Lang Core](https://github.com/thesysdev/openui/tree/main/packages/lang-core). Rebuild it with `npm run build:coach` after editing `coach/intelligence.js`. Pages builds the same bundle. No model account or API key is required.

The planner accepts 5, 10 or 15 minutes, equipment and a training focus. When the browser reports an already available on-device LanguageModel, submitting a wish asks it to select one of 18 allowed OpenUI programs. Other browsers, timeouts and invalid responses use labelled Dutch keyword matching. Dropdowns work without a language model. Only the typed wish and current planner defaults are passed to that model. It has no tools or access to camera frames, check-ins, payments or group settings.

Today's completed sets keep counts, total movement time and speed rejections on this device per group and day. Tempo excludes rests between reps. The app estimates time using at least 3.2 seconds per rep plus three 45-second breaks. Only the owner can review a proposed group workout in the existing editor; it requires a separate save. A started routine stays locked for that day.

## Custom workouts

On Today, choose **Workout maken**. Search 31 tracked exercises or filter by category and equipment. Tap a thumbnail to preview the movement and camera setup, or tap the card to add a set. Choose 1–12 sets, including repeats. Select 5, 8, 10, 12, 15, 20, 25 or 30 reps per set. Drag the handles or use the arrow buttons to reorder. Save to **Mijn workouts** only, or save and apply the routine to the active group as its creator. Onboarding and group forms also have a builder; confirm the form to apply the choice.

The personal library is local to this browser and Pressure user. Updating or deleting a saved copy does not alter a group's scheduled routine. **Los trainen** starts an independent camera session without changing group check-ins, streak or progress. On Pages, share the latest invitation to update a friend's group plan.

## Persisted onboarding + group config

The app persists user + group configuration in `localStorage` under `pressure.mvp.v1`.

- Try a bodyweight routine without entering details, or enter a first name to create a group. Pressure suggests a team name. Full invitation links skip group setup.
- The group creator can choose any daily deadline (local device time) on the start screen or under Groep → Groep & deadline. On Pages, share the updated invitation after edits.
- Group creation updates the stored config and propagates to Home/Group/Create screens.
- Invite links now include a compact, self-contained group snapshot (`?join=...&g=...`) so teammates can join even without a backend.

## Team scores

The finish board orders completed workouts by finish time in the viewer's time zone. Duration runs from the first detected descent through the final required rep, including breaks, not the confirmation tap. The quickest duration is shown separately. Times come from device clocks and are not proof for billing. The camera's 3.2 s reference matches the example; only a cycle shorter than 450 ms is rejected for speed.

For opt-in online status and automatic day scores without the prototype API, run the [group presence service](backend/presence/README.md). Static Pages alone does not sync devices.

On GitHub Pages, join the same group using the full invitation link. After finishing an exercise, go to Rank → Vandaag → Deel mijn stand. Send the copied link privately. Friends can open it in the browser they joined with or paste it into the day board. Updates require a new link. The fragment contains the display name, group ID, day, a random daily score ID and the exercise count. Links are self-reported, can be edited and never affect billing, personal workout credit or total points.

With the prototype API configured, the group and day board refresh every 15 seconds while visible. Run a single backend process on a trusted test network only. The JSON prototype has no production authentication or access control. For the two-browser integration test, point PRESSURE_TEST_API at a disposable local API with the test site's origin allowed, then run `npx playwright test tests/team.spec.mjs`.

## Local fallback assets

Real-photo fallback assets are stored in `assets/` and are sourced from Pexels while Nano Banana image generation is quota-blocked:

- `trace-athlete-lunge.jpg`: https://www.pexels.com/photo/focused-athlete-performing-lunges-with-dumbbells-33185468/
- `trace-athlete-squat.jpg`: https://www.pexels.com/photo/woman-performing-squats-in-modern-gym-setting-29259728/

## Exercise data

The builder offers 31 exercises. The 25 additions in `assets/exercise-catalog.js` are a curated subset of `hasaneyldrm/exercises-dataset`. The app uses stable internal IDs for saved routines and the prototype API; dataset IDs identify the source records, not motion models.

- [Pinned source](https://github.com/hasaneyldrm/exercises-dataset/tree/7455efae41b330c265e7cd4b78dfa848e7ce5ebd) · [License](assets/exercises-dataset-LICENSE.txt)
- Used fields: exercise names, target muscles, equipment, muscle groups, and rewritten coaching cues
- Not bundled: Gym visual thumbnails or GIF media from that repository

The upstream non-media exercise data is MIT licensed; the media has separate Gym visual terms, so Pressure only uses the data layer unless a separate media license is obtained.

## Camera intelligence

The camera screen now uses a pose-first vision layer:

- Live camera preview through `getUserMedia`
- MediaPipe Pose Landmarker on the front camera for body landmarks
- Mirrored skeleton overlay and live counter. Each exercise loads one silent, locally hosted 3D demo on demand. Pause, scrub or play at half speed. The original six also support switching angles; the additions show a single recommended view. Reduced-motion starts paused; original SVG examples remain as fallback.
- [TalktoFit source, MIT notice and rendering details](assets/form/LICENSE.txt) for the demonstrations and thumbnails. See also the [bench license](assets/form/gym3d-LICENSE.txt). No TalktoFit branding or Gym visual GIFs are included.
- Pick a routine during setup or under Groep → Routine wijzigen. The templates have four steps, while custom routines use the actual set count for progress and completion. Use the front camera. Face the phone for jumping jacks and lateral raises; for side views turn your body, not the phone. Follow the framing cue for the selected exercise.
- The first completed exercise locks today's routine on this device. Share a fresh full invitation after edits on Pages. Joined members see a read-only routine in the UI; this is not server-side authorization.
- Without camera access or the pose model, examples still work but no repetitions are awarded.
- Tap **Stemcoach** beside the camera counter for Dutch spoken counts, framing tips and a goal cue. Off by default, remembered on this device. Uses browser speech synthesis (prefers a local Dutch voice), not microphone input. If speech is unavailable, the visual counter and instructions still work.

See `docs/rfdetr-integration.md` and `backend/rfdetr_api_example.py`.

Run `PRESSURE_VIDEO_TEST=1 npm run test:smoke` to include MediaPipe on 37 buffered 3D clips (requires network access to WASM and the model). The video checks cover the original four movement families in two views and compare each new clip against all catalog profiles. A rep requires a stable starting pose, an excursion and a return. Variants can share motion geometry: a curl does not establish palm orientation, and a bridge does not prove which leg carried the load. The tests include mirrored landmark geometry, pauses, lost tracking and partial movements. They are not a physical phone trial. For device acceptance, open the HTTPS site on iOS Safari and Android Chrome, grant the front camera, perform three complete reps and a half rep per family, then pause or leave the frame during a rep. Confirm only the three full reps count, the overlay follows the person, and stopping releases the camera. The counter measures movement, not equipment or identity; it is not payment evidence.

## Payment model

The beta intentionally does not use "winner gets the pot". The safer direction is:

- Stripe Billing subscription for app access
- Explicit saved payment method for future miss fees
- Miss fees as platform commitment fees
- Rank/perks for winners without cash-out

See `docs/payment-strategy.md`.

Backend sketch: `backend/payment_api_example.py` has the Stripe endpoints for Checkout subscription, saved payment method setup, miss-fee charge, and webhook handling.

## Backend (optional)

For wiring the frontend to real endpoints (Stripe, group, member, check-in, and ledger persistence), run the unified API server:

```bash
.venv/bin/python -m pip install fastapi uvicorn stripe
.venv/bin/python -m uvicorn backend.app:app --port 8001
```

What the backend enables:

- Group persistence/sync (`/api/groups`, `/api/invites`)
- Members + check-ins (`/api/members`, `/api/checkins`)
- Payment-safe billing endpoints (`/api/payments/*`) with local-safe fallbacks when Stripe isn’t configured
- Shared ledger events (`/api/ledger`)

Stripe safety defaults:

- Live keys (`sk_live_...`) are treated as **disabled** by default (fail-closed).
- To allow live keys intentionally, set `PRESSURE_STRIPE_ALLOW_LIVE=1` and `PRESSURE_STRIPE_MODE=live_allowed`.
- For test-only usage (recommended), use `sk_test_...` and keep defaults.

Then set the frontend API base in onboarding (or manually):

```js
localStorage.setItem("pressureApiBase", "http://localhost:8001");
```

## Verify

```bash
node --check script.js
python3 -m compileall -b backend
node scripts/a11y_check.mjs
```

## GitHub Pages

This repo is configured for GitHub Pages through `.github/workflows/pages.yml`.

After pushing to GitHub:

1. Open the repository on GitHub.
2. Go to `Settings` -> `Pages`.
3. Set `Source` to `GitHub Actions`.
4. The workflow will publish the static app.

The preview URL will look like:

```text
https://<username>.github.io/<repo-name>/
```

To connect a new empty GitHub repository from this local folder:

```bash
git remote add origin https://github.com/<username>/<repo-name>.git
git push -u origin main
```

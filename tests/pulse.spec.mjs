import { test, expect } from "@playwright/test";
import { createPresence } from "../backend/presence/server.mjs";

async function setup(page, name, invite) {
  await page.goto(invite || (process.env.PRESSURE_TEST_SITE || "/") + "#onboard");
  if (invite) {
    await expect(page.locator("#invite-team-name")).toHaveText("Ochtendclub");
    await expect(page.locator("#onboard-group-code")).toBeHidden();
  }
  await page.fill("#onboard-name", name);
  if (!invite) await page.fill("#onboard-group-name", "Ochtendclub");
  await page.click("#onboard-submit");
  await expect(page.locator("#screen-home")).toBeVisible();
}

test("group challenge works without a server or permissions", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await setup(page, "Sam");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { value: async ({ text }) => { window.shared = text; } });
  });
  await page.click("#notifications-button");
  await expect(page.locator("#pulse-settings > summary")).toBeFocused();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async value => { window.idCopied = value === state.group.id; },
    } });
  });
  await page.click("#pulse-admin summary");
  await page.click("#pulse-copy-id");
  await expect(page.locator("#pulse-copy-status")).toContainText("gekopieerd");
  expect(await page.evaluate(() => window.idCopied)).toBe(true);
  await page.fill("#pulse-url", "http://example.org");
  await page.click("#pulse-enable");
  await expect(page.locator("#pulse-error")).toContainText("https://");
  await page.click("#pulse-share");
  const shared = await page.evaluate(() => window.shared);
  expect(shared).toContain("Ochtendclub");
  expect(shared).not.toMatch(/join=|group_|apiBase|live=|user_/);
  await expect(page.locator("#pulse-stat")).toHaveText("Niet verbonden");
  expect(await page.locator(".pulse").evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true);
});

test("two browsers join by invitation, opt in and train together", async ({ browser, page, baseURL }) => {
  const friend = await browser.newPage({ baseURL, viewport: { width: 320, height: 640 } });
  await setup(page, "Sam Sno");
  await page.click("#pulse-home");
  const invite = await page.inputValue("#group-invite-link-input");
  const groupId = await page.evaluate(() => state.group.id);
  const server = createPresence({ groupId, origin: new URL(baseURL).origin });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const host = "http://127.0.0.1:" + server.address().port;
  try {
    await setup(friend, "Noor", invite);
    await page.click("#pulse-settings > summary");
    await page.fill("#pulse-url", host);
    await page.click("#pulse-enable");
    await expect(page.locator("#pulse-stat")).toHaveText("1 online");
    await friend.goto("/#group?live=" + encodeURIComponent(host));
    await expect(friend.locator("#pulse-url")).toHaveValue(host);
    await expect(friend.locator("#pulse-admin")).toBeHidden();
    await expect(friend.locator("#pulse-stat")).toHaveText("Niet verbonden");
    await friend.click("#pulse-enable");
    await expect(friend.locator("#pulse-stat")).toHaveText("2 online");
    await friend.reload();
    await expect(friend.locator("#pulse-members")).toHaveText("SamOnline");
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 250;
        const stream = canvas.captureStream(24);
        setInterval(() => canvas.getContext("2d").fillRect(0, 0, 250, 250), 40);
        return stream;
      };
      vision.poseLandmarker = { detectForVideo() {
        const points = Array.from({ length: 33 }, () => ({ visibility: 0 }));
        const pose = window.squat ? [[120, 80], [95, 130], [145, 145], [120, 190]]
          : [[120, 40], [120, 100], [120, 145], [120, 190]];
        pose.forEach(([left, top], index) => {
          points[[11, 23, 25, 27][index]] = { x: left / 250, y: top / 250, visibility: 1 };
        });
        return { landmarks: [points] };
      } };
    });
    await page.click("#pulse-go");
    await expect.poll(() => page.evaluate(() => vision.counter.expected)).toBe("bottom");
    await expect(friend.locator("#pulse-toast")).toBeHidden();
    await page.evaluate(() => { window.squat = true; });
    await expect(friend.locator("#pulse-message")).toContainText("Sam traint nu");
    await expect(friend.locator("#pulse-members")).toContainText("Traint nu");
    await expect(page.locator("#pulse-toast")).toBeHidden();
    await friend.click("#pulse-join");
    await expect(friend.locator("#screen-camera")).toBeVisible();
    await page.click("#pause-trace");
    await friend.evaluate(() => showScreen("group"));
    await expect(friend.locator("#pulse-members")).toHaveText("SamOnline");
    await expect(friend.locator("#pulse-toast")).toBeHidden();
    await page.evaluate(() => {
      state.todayChecks = 4;
      workout.finishedAt = Date.now();
      workout.startedAt = workout.finishedAt - 135000;
      saveWorkout();
      showScreen("home");
    });
    await expect(friend.locator("#group-finish")).toContainText("2 min 15 s", { timeout: 16000 });
    await expect(friend.locator("#group-finish")).toContainText("Sam");
    await friend.click("#group-scores");
    await expect(friend.locator("#rank-finish time")).toHaveCount(1);
    await friend.click('[data-screen-target="group"]');
    await friend.click("#pulse-settings > summary");
    await friend.uncheck("#pulse-alerts");
    await friend.reload();
    await expect(friend.locator("#pulse-alerts")).not.toBeChecked();
    await friend.click("#pulse-settings > summary");
    await friend.click("#pulse-off");
    await friend.reload();
    await expect(friend.locator("#pulse-stat")).toHaveText("Niet verbonden");
  } finally {
    server.close();
    await friend.close();
  }
});

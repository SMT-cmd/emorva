import assert from "node:assert/strict";
import { pathToFileURL, fileURLToPath } from "node:url";
const { chromium } = await import(
  process.env.PLAYWRIGHT_ENTRY
    ? pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href
    : "playwright-core"
);
const origin = process.env.EMORVA_QA_URL || "http://127.0.0.1:4187";
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--no-sandbox"],
});
try {
  for (const width of [320, 390, 768]) {
    const context = await browser.newContext({
      viewport: { width, height: 790 },
      hasTouch: true,
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    const state = { linked: true, photos: 0, videos: 0, saved: 0, shared: 0 };
    const writes = [],
      financial = [];
    await context.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        p = url.pathname;
      if (url.origin !== origin) return route.abort();
      if(p==="/app"){
        const response=await route.fetch();
        return route.fulfill({response,headers:{...response.headers(),"content-security-policy":"img-src 'self' data:"}});
      }
      if (!p.startsWith("/api/")) return route.continue();
      const ok = (json) => route.fulfill({ json });
      if (/checkout|quote|receipt|wallet|credits|crown/.test(p))
        financial.push(p);
      if (p === "/api/me")
        return ok({
          id: "demo",
          status: "active",
          ageAssurance: "passed",
          profile: { public_name: "Test", visibility: "hidden" },
          intents: ["friends"],
          wallets: [],
          telegramAlbumEnabled: true,
        });
      if (p === "/api/telegram/album") {
        assert.equal(req.headers().authorization, "tma signed-fixture");
        if (req.method() === "POST") {
          if (req.headers()["content-type"] === "image/jpeg") {
            assert.ok(req.postDataBuffer().length > 128);
            writes.push("photo");
            state.photos = state.saved = 1;
          } else {
            const data = req.postDataJSON();
            assert.ok(data.confirmed);
            writes.push(data.action);
            state.shared = data.action === "share" ? 1 : 0;
          }
        }
        return ok(state);
      }
      if (p === "/api/introductions")
        return ok({
          checkoutAvailable: true,
          requests: [
            {
              id: "fixture",
              websiteCheckout: true,
              state: "pending_payment",
              intent_id: "friends",
              direction: "received",
              expires_at: new Date(Date.now() + 3600000).toISOString(),
            },
          ],
        });
      return ok({ enabled: false, signedIn: false });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5500);
    await page.addInitScript(() => {
      window.Telegram = {
        WebApp: { initData: "signed-fixture", ready() {}, expand() {} },
      };
    });
    const btn = (name) => page.getByRole("button", { name, exact: true });
    const fit = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    await page.goto(origin + "/app?view=profile&section=media");
    await page
      .locator(".tg-picker input")
      .setInputFiles(
        fileURLToPath(
          new URL("../../public/assets/portrait.jpg", import.meta.url),
        ),
      );
    await btn("Save privately").waitFor();
    await page.locator(".tg-album img").evaluate(image=>image.decode());
    await page.getByText(/Preview.*Not uploaded yet/).waitFor();
    assert.deepEqual(writes, []);
    await fit();
    await btn("Save privately").click();
    await page.getByText(/Added privately/).waitFor();
    await btn("Select all for future matches").click();
    await btn("Cancel").click();
    assert.deepEqual(writes, ["photo"]);
    await btn("Select all for future matches").click();
    await btn("Confirm selection").click();
    await btn("Stop sharing").click();
    await btn("Confirm private mode").click();
    await page.getByText("Future sharing is off.").waitFor();
    await fit();
    assert.deepEqual(writes, ["photo", "share", "private"]);
    await page.goto(origin + "/app?view=requests");
    await page.getByText(/You both agreed/).waitFor();
    assert.equal(
      await page
        .locator('a[href*="wallet"],a[href*="/crown"],a[href*="/app/credits"]')
        .count(),
      0,
    );
    assert.deepEqual(financial, []);
    await fit();
    console.log(
      width,
      "photo, confirm, privacy, payment controls and shared requests passed",
    );
    await context.close();
  }
} finally {
  await browser.close();
}

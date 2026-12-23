// Records the short videos of the "How to" page from the real screens, with made-up shops.
// Run it again when those screens change: bash tests/e2e/run.sh record-help.js   (needs ffmpeg)
// ONLY=stamp,gift records just those.
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");

const APP = process.env.APP_URL;
const OUT = "public/help";
const RAW = "test-results/video";
const SIZE = { width: 390, height: 844 };
const sql = (q) => execFileSync("psql", ["-d", process.env.DB, "-Atq", "-v", "ON_ERROR_STOP=1", "-c", q]).toString().trim();

/** A ring where the finger touches, so the viewer sees what was pressed */
function showTaps() {
  addEventListener(
    "pointerdown",
    (e) => {
      const dot = document.createElement("div");
      dot.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;width:54px;height:54px;border-radius:50%;left:${e.clientX - 27}px;top:${e.clientY - 27}px;background:rgba(255,198,41,.55);border:3px solid #2a1140`;
      document.body.appendChild(dot);
      dot.animate([{ transform: "scale(.5)", opacity: 1 }, { transform: "scale(1.25)", opacity: 0 }], { duration: 700, easing: "ease-out" }).onfinish = () => dot.remove();
    },
    true,
  );
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(RAW, { recursive: true });
  const browser = await chromium.launch();
  const owner = sql("select id from owner_profiles where email='s1@x.eg'");
  const biz = sql("select business_id from owner_profiles where email='s1@x.eg'");
  const base = { viewport: SIZE, locale: "ar-EG", timezoneId: "Africa/Cairo", isMobile: true, hasTouch: true };

  // Sign in once per language; every video then starts already signed in
  const signedIn = {};
  for (const lang of ["ar", "en"]) {
    const context = await browser.newContext(base);
    const page = await context.newPage();
    await page.goto(`${APP}/login`);
    await page.waitForLoadState("networkidle");
    await page.locator("#li-id").fill("s1@x.eg");
    await page.locator("#li-pass").fill("password1");
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL(/dashboard/);
    if (lang === "en") await page.getByRole("button", { name: "EN", exact: true }).click();
    await page.waitForTimeout(1000);
    signedIn[lang] = await context.storageState();
    await context.close();
  }

  const pause = (page, ms = 1100) => page.waitForTimeout(ms);
  const tap = async (page, locator) => {
    // In the middle of the screen, clear of the bars that stick to the top and bottom
    await locator.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "smooth" }));
    await pause(page, 500);
    await locator.tap();
    await pause(page);
  };
  const type = async (page, locator, text) => {
    await locator.tap();
    await locator.pressSequentially(text, { delay: 130 });
    await pause(page, 700);
  };
  const id = (page, name) => page.getByTestId(name);

  /** A card of the first shop with this many stamps and, if asked, one gift waiting */
  const pickCard = (nth) => sql(`select lc.id from loyalty_cards lc join business_memberships m on m.id=lc.membership_id where lc.business_id='${biz}' and m.hidden_at is null and not m.pending and lc.rewards_available=0 order by lc.id offset ${nth} limit 1`);
  const phoneOf = (card) => sql(`select right(c.phone_e164, 4) from loyalty_cards lc join business_memberships m on m.id=lc.membership_id join customers c on c.id=m.customer_id where lc.id='${card}'`);
  const nameIt = (card, name) => sql(`update business_memberships set display_name='${name}' where id=(select membership_id from loyalty_cards where id='${card}')`);
  const yesterday = () => sql(`set session_replication_role=replica; update stamp_transactions set created_at=created_at-interval '2 days' where business_id='${biz}' and created_at > now()-interval '1 day'`);
  const stampCard = pickCard(0);
  const giftCard = pickCard(1);
  const messageCard = pickCard(2);
  nameIt(stampCard, "منى السيد");
  nameIt(giftCard, "مصطفى فؤاد");
  nameIt(messageCard, "كريم حسن");
  // One full round of stamps makes a real gift for the gift video
  const needed = Number(sql(`select stamps_required from loyalty_programs where business_id='${biz}' limit 1`));
  const giveGift = () => {
    for (let i = 0; i < needed + 1 && sql(`select rewards_available from loyalty_cards where id='${giftCard}'`) === "0"; i++)
      sql(`select set_config('request.uid','${owner}',false); select owner_issue_stamp('${giftCard}',true,'phone',null)`);
  };
  yesterday();

  const clips = {
    async stamp(page) {
      await tap(page, id(page, "open-find"));
      await type(page, id(page, "find-input"), phoneOf(stampCard));
      await tap(page, id(page, "find-row").first());
      await tap(page, id(page, "add-stamp"));
      await pause(page, 1500);
    },
    async code(page) {
      await tap(page, id(page, "open-code"));
      await id(page, "shop-code").waitFor();
      await pause(page, 3500);
    },
    async gift(page) {
      await tap(page, id(page, "open-find"));
      await type(page, id(page, "find-input"), phoneOf(giftCard));
      await tap(page, id(page, "find-row").first());
      await tap(page, id(page, "give-gift").first());
      await tap(page, id(page, "gift-yes"));
      await pause(page, 1500);
    },
    async new(page, lang) {
      await tap(page, id(page, "open-new"));
      await type(page, id(page, "new-phone"), lang === "ar" ? "01000000701" : "01000000702");
      await type(page, id(page, "new-name"), lang === "ar" ? "سارة علي" : "Sara Ali");
      await tap(page, id(page, "new-submit"));
      await pause(page, 1500);
    },
    async poster(page) {
      await tap(page, page.locator('nav[aria-label="Mobile bottom navigation"] a[href="/dashboard/more"]'));
      await tap(page, id(page, "more").locator('a[href="/dashboard/poster"]'));
      await id(page, "poster-print").and(page.locator(":enabled")).waitFor();
      // The address of the test machine must not be on screen
      await page.evaluate(() => scrollTo({ top: 0, behavior: "smooth" }));
      await pause(page, 1500);
      await id(page, "copy-join").scrollIntoViewIfNeeded();
      await pause(page, 2000);
    },
    async card(page) {
      await tap(page, page.locator('nav[aria-label="Mobile bottom navigation"] a[href="/dashboard/program"]'));
      await tap(page, id(page, "stamps-more"));
      await tap(page, id(page, "save"));
      // Shops with cards already open are asked what happens to them
      if (await id(page, "open-cards-save").count()) await tap(page, id(page, "open-cards-save"));
      await pause(page, 1500);
    },
    async team(page, lang) {
      await tap(page, page.locator('nav[aria-label="Mobile bottom navigation"] a[href="/dashboard/more"]'));
      await tap(page, id(page, "more").locator('a[href="/dashboard/team"]'));
      await tap(page, id(page, "add-staff"));
      await type(page, page.locator("#staff-name"), lang === "ar" ? "محمد" : "Mohamed");
      await type(page, page.locator("#staff-email"), `help-${lang}@test.example`);
      await tap(page, id(page, "add-staff-submit"));
      await id(page, "staff-credentials").scrollIntoViewIfNeeded();
      await pause(page, 2000);
    },
    async whatsapp(page) {
      // One stamp from the gift: the button that writes that message shows
      sql(`update loyalty_cards set current_stamps=coalesce(stamps_required, ${needed})-1 where id='${messageCard}'`);
      await tap(page, page.locator('nav[aria-label="Mobile bottom navigation"] a[href="/dashboard/customers"]'));
      await tap(page, id(page, "customer-row").filter({ hasText: "كريم حسن" }).first());
      await tap(page, id(page, "wa-reminder"));
      // Back from WhatsApp: did you send it?
      await pause(page, 2500);
    },
  };
  const startsAt = { stamp: "/dashboard/stamp", code: "/dashboard/stamp", gift: "/dashboard/stamp", new: "/dashboard/stamp", poster: "/dashboard", card: "/dashboard", team: "/dashboard", whatsapp: "/dashboard" };

  const only = process.env.ONLY ? process.env.ONLY.split(",") : Object.keys(clips);
  for (const name of only) {
    for (const lang of ["ar", "en"]) {
      if (name === "gift") giveGift();
      yesterday();
      const context = await browser.newContext({ ...base, storageState: signedIn[lang], recordVideo: { dir: RAW, size: SIZE } });
      await context.addInitScript(showTaps);
      // WhatsApp itself isn't part of the video
      await context.route("https://wa.me/**", (route) => route.abort());
      const began = Date.now();
      const page = await context.newPage();
      context.on("page", (other) => other.close().catch(() => {}));
      page.setDefaultTimeout(15000);
      try {
        await page.goto(APP + startsAt[name]);
        await page.waitForLoadState("networkidle");
        await pause(page, 900);
        const skip = (Date.now() - began) / 1000 - 0.1;
        await clips[name](page, lang);
        const video = page.video();
        await context.close();
        const raw = await video.path();
        const file = `${OUT}/${name}-${lang}`;
        execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(skip), "-i", raw, "-an", "-vf", "scale=390:-2,fps=20", "-c:v", "libx264", "-preset", "slow", "-crf", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart", `${file}.mp4`]);
        execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "1.8", "-i", `${file}.mp4`, "-frames:v", "1", "-q:v", "6", `${file}.jpg`]);
        console.log("ok  ", file, Math.round(fs.statSync(`${file}.mp4`).size / 1024), "KB");
      } catch (error) {
        console.log("FAIL", name, lang, error.message.slice(0, 500));
        process.exitCode = 1;
        await page.screenshot({ path: `${RAW}/failed-${name}-${lang}.png` }).catch(() => {});
        await context.close();
      }
    }
  }
  await browser.close();
})();

// The things that must never break, in a real browser as people do them:
// a shop registers, a customer joins, the staff member signs in and stamps, the gift is given.
// Started by tests/e2e/run.sh, which sets up the database, the stand-in sign-in service and the app.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");

const APP = process.env.APP_URL;
const SHOTS = "test-results";
const sql = (q) => execFileSync("psql", ["-d", process.env.DB, "-Atq", "-v", "ON_ERROR_STOP=1", "-c", q]).toString().trim().split("\n").pop();

const OWNER = { email: "owner@test.example", password: "ward-7asal-55" };
const STAFF = { email: "helper@test.example", password: "tamr-hendi-42" };
const CUSTOMER = "01000000123";

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const pages = [];
  /** A new phone: nothing remembered */
  const phone = async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ar-EG", timezoneId: "Africa/Cairo", isMobile: true, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => {
      console.log("page error:", e.message.slice(0, 300));
      process.exitCode = 1;
    });
    pages.push(page);
    return page;
  };
  const signIn = async (page, who) => {
    await page.goto(`${APP}/login`);
    await page.waitForLoadState("networkidle");
    await page.locator("#li-id").fill(who.email);
    await page.locator("#li-pass").fill(who.password);
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL(/dashboard/);
  };
  const step = async (name, work) => {
    await work();
    console.log("ok  ", name);
  };

  let slug, owner, card;
  try {
    owner = await phone();
    await step("a new shop registers and waits for activation", async () => {
      await owner.goto(`${APP}/login?view=signup`);
      await owner.waitForLoadState("networkidle");
      await owner.locator("#su-shop").fill("حلاقة التجربة");
      await owner.locator("fieldset button").first().click();
      await owner.locator("#su-wa").fill("01000000001");
      await owner.locator('button[type="submit"]').click();
      await owner.locator("#su-email").fill(OWNER.email);
      await owner.locator("#su-pass").fill(OWNER.password);
      await owner.locator('button[type="submit"]').click();
      await owner.locator("#su-email").waitFor({ state: "detached" });
      assert.equal(sql(`select count(*) from owner_profiles where email='${OWNER.email}' and coalesce(access_expires_at, now() - interval '1 day') < now()`), "1", "the new shop exists and is not active yet");
      slug = sql(`select b.slug from businesses b join owner_profiles o on o.business_id=b.id where o.email='${OWNER.email}'`);
    });

    await step("the admin activates it and the owner gets in", async () => {
      const admin = sql("select id from owner_profiles where role='admin' limit 1");
      const id = sql(`select id from owner_profiles where email='${OWNER.email}'`);
      sql(`select set_config('request.uid','${admin}',false); select admin_renew('${id}','free',1)`);
      // Two stamps a gift, so the test reaches the gift quickly
      sql(`update loyalty_programs set stamps_required=2 where business_id=(select business_id from owner_profiles where id='${id}')`);
      // On another phone, the way an owner comes back
      owner = await phone();
      await signIn(owner, OWNER);
    });

    await step("the owner adds a staff member", async () => {
      await owner.goto(`${APP}/dashboard/team`);
      await owner.getByTestId("add-staff").click();
      await owner.locator("#staff-name").fill("مساعد التجربة");
      await owner.locator("#staff-email").fill(STAFF.email);
      await owner.locator("#staff-password").fill(STAFF.password);
      await owner.getByTestId("add-staff-submit").click();
      await owner.getByTestId("staff-credentials").waitFor();
    });

    const customer = await phone();
    await step("a customer joins and gets a card", async () => {
      await customer.goto(`${APP}/join/${slug}`);
      await customer.waitForLoadState("networkidle");
      await customer.locator('input[type="tel"]').fill(CUSTOMER);
      await customer.locator('form input[type="text"]').fill("زبون التجربة");
      await customer.locator('form button[type="submit"]').click();
      await customer.waitForURL(/\/card\//);
      card = sql(`select lc.id from loyalty_cards lc join business_memberships m on m.id=lc.membership_id join customers c on c.id=m.customer_id where c.phone_e164='+20${CUSTOMER.slice(1)}'`);
      assert.ok(card, "a card was made");
    });

    const staff = await phone();
    const stamp = async () => {
      await staff.goto(`${APP}/dashboard/stamp?card=${card}`);
      await staff.getByTestId("add-stamp").click();
      await staff.getByTestId("result-screen").waitFor();
    };
    const count = () => sql(`select current_stamps || '/' || rewards_available from loyalty_cards where id='${card}'`);

    await step("the staff member signs in and can't open the owner's pages", async () => {
      await signIn(staff, STAFF);
      await staff.goto(`${APP}/dashboard/team`);
      await staff.waitForURL((url) => !url.pathname.startsWith("/dashboard/team"));
    });

    await step("the first stamp is counted", async () => {
      await stamp();
      assert.equal(count(), "1/0");
    });

    await step("the second stamp makes a gift, and the customer sees it", async () => {
      sql(`update stamp_transactions set created_at = created_at - interval '2 days' where card_id='${card}'`);
      await stamp();
      assert.equal(count(), "0/1");
      await customer.reload();
      await customer.getByTestId("gift-face").or(customer.getByTestId("show-gift")).first().waitFor();
    });

    await step("the gift is given once and leaves the card", async () => {
      await staff.getByTestId("result-give").click();
      await staff.getByTestId("gift-yes").click();
      await staff.locator('[data-kind="gift"]').waitFor();
      assert.equal(count(), "0/0");
    });
  } catch (error) {
    console.log("FAIL", error.message.slice(0, 800));
    process.exitCode = 1;
    for (const [i, page] of pages.entries()) await page.screenshot({ path: `${SHOTS}/failed-${i}.png` }).catch(() => {});
  }
  await browser.close();
  console.log(process.exitCode ? "the change must not go live" : "all flows work");
})();

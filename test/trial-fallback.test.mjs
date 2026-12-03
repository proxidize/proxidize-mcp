import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { allPlans, startFakeApi } from "./helpers.mjs";

let api, discoverPlans, runWithToken;

before(async () => {
  // Users with no Subscription rows (e.g. free trials) vs. a paid user.
  api = await startFakeApi({
    plansFor: (auth) => (auth === "Bearer paid" ? allPlans : {}),
  });
  process.env.PROXIDIZE_BASE_URL = api.url;
  process.env.PROXIDIZE_DISABLE_ANALYTICS = "1";
  ({ discoverPlans } = await import("../dist/server.js"));
  ({ runWithToken } = await import("../dist/context.js"));
});

after(() => api.close());

test("falls back to user-info usernames when /subscription is empty (free trial)", async () => {
  const plans = await runWithToken("trial", () => discoverPlans());
  assert.deepEqual(plans, { perProxyUser: "u", perGbUser: "u", resiUser: "u" });
  const paths = api.requests.filter((r) => r.auth === "Bearer trial").map((r) => r.path);
  for (const p of ["/perproxy/mobile/user-info", "/pergb/mobile/user-info", "/pergb/residential/user-info"]) {
    assert.ok(paths.includes(p), `expected a call to ${p}`);
  }
});

test("does not call user-info when the account has subscriptions", async () => {
  const plans = await runWithToken("paid", () => discoverPlans());
  assert.deepEqual(plans, {
    perProxyUser: "per-proxy-user",
    perGbUser: "mobile-user",
    resiUser: "residential-user",
  });
  const paths = api.requests.filter((r) => r.auth === "Bearer paid").map((r) => r.path);
  assert.equal(paths.some((p) => p.endsWith("/user-info")), false);
});

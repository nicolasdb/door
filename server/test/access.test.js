/**
 * Access engine tests. Run with: npm test  (node --test, no dependencies)
 */

const { test } = require("node:test");
const assert = require("node:assert");
const { AccessControl } = require("../core/access");

const tiers = [
  {
    name: "member",
    description: "Members: 8h-20h",
    daysOfWeek: "anytime",
    timeRange: "8-20",
    sources: {
      discord: { roleId: "role-member" },
      matrix: { minPowerLevel: 10, maxPowerLevel: 49 },
    },
  },
  {
    name: "trusted",
    description: "Trusted: anytime",
    daysOfWeek: "anytime",
    timeRange: "anytime",
    sources: {
      discord: { roleId: "role-trusted" },
      matrix: { minPowerLevel: 50 },
    },
  },
  {
    name: "tuesday-club",
    description: "Tuesdays 18h-23h only",
    daysOfWeek: ["Tuesday"],
    timeRange: "18-23",
    sources: {},
  },
];

function engineWith(memberships) {
  const access = new AccessControl(tiers);
  access.setMemberships("test", new Map(Object.entries(memberships)));
  return access;
}

// A Tuesday at 10:00 and at 21:00 local time.
const tuesdayMorning = new Date(2026, 6, 14, 10, 0);
const tuesdayEvening = new Date(2026, 6, 14, 21, 0);
const tuesdayNight = new Date(2026, 6, 14, 23, 30);

test("unknown member is denied with a helpful reason", () => {
  const access = engineWith({});
  const result = access.check("test:nobody", tuesdayMorning);
  assert.equal(result.granted, false);
  assert.match(result.reason, /No access tier/);
});

test("member tier grants inside its hour range", () => {
  const access = engineWith({
    "test:alice": { displayName: "Alice", tierNames: ["member"] },
  });
  assert.equal(access.check("test:alice", tuesdayMorning).granted, true);
});

test("member tier denies outside its hour range, with the range in the reason", () => {
  const access = engineWith({
    "test:alice": { displayName: "Alice", tierNames: ["member"] },
  });
  const result = access.check("test:alice", tuesdayNight);
  assert.equal(result.granted, false);
  assert.match(result.reason, /8-20/);
});

test("trusted tier grants at any hour", () => {
  const access = engineWith({
    "test:bob": { displayName: "Bob", tierNames: ["trusted"] },
  });
  assert.equal(access.check("test:bob", tuesdayNight).granted, true);
});

test("holding several tiers: any allowing tier grants", () => {
  const access = engineWith({
    "test:carol": { displayName: "Carol", tierNames: ["member", "trusted"] },
  });
  assert.equal(access.check("test:carol", tuesdayNight).granted, true);
});

test("day-of-week restriction applies", () => {
  const access = engineWith({
    "test:dave": { displayName: "Dave", tierNames: ["tuesday-club"] },
  });
  assert.equal(access.check("test:dave", tuesdayEvening).granted, true);
  const wednesdayEvening = new Date(2026, 6, 15, 21, 0);
  const result = access.check("test:dave", wednesdayEvening);
  assert.equal(result.granted, false);
  assert.match(result.reason, /Wednesday/);
});

test("setMemberships replaces one adapter's members without touching others", () => {
  const access = new AccessControl(tiers);
  access.setMemberships(
    "discord",
    new Map([["discord:1", { displayName: "D", tierNames: ["member"] }]]),
  );
  access.setMemberships(
    "matrix",
    new Map([["matrix:@m:x", { displayName: "M", tierNames: ["trusted"] }]]),
  );
  assert.ok(access.getMember("discord:1"));
  assert.ok(access.getMember("matrix:@m:x"));

  access.setMemberships("discord", new Map());
  assert.equal(access.getMember("discord:1"), null);
  assert.ok(access.getMember("matrix:@m:x"), "matrix member must survive");
});

test("invalid timeRange is rejected at construction", () => {
  assert.throws(
    () =>
      new AccessControl([
        { name: "bad", daysOfWeek: "anytime", timeRange: "whenever" },
      ]),
    /Invalid timeRange/,
  );
});

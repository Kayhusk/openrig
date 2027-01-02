import test from "node:test";
import assert from "node:assert/strict";
import { podReminders, journalReminders, frontPageReminders, standingRegistrar } from "../../daemon/assets/plugins/openrig-core/skills/digests/scripts/digests.mjs";
import { activeReminders, stoppedByPerson } from "../../daemon/assets/plugins/openrig-core/skills/needs-notes/scripts/needs-notes.mjs";

// A kernel caller's own-rig default cannot see a Studio-registered job addressed to another team's lead.
const job = (message, extra = {}) => ({ jobId: "other-duty", policy: "periodic-reminder", state: "active", targetSession: "lead@other",
  registeredBySession: "openrig-studio", registeredByGeneration: null, intervalSeconds: 86400,
  registeredAt: "2027-01-01T00:00:00Z", specYaml: `message: ${JSON.stringify(message)}`, ...extra });
const runWith = jobs => args => {
  assert.equal(args[0], "watchdog"); assert.equal(args[1], "list");
  return args.includes("--all-rigs") ? jobs : [];
};

test("team and journal lookups keep another rig's existing duties", () => {
  const post = job("node /s/digests.mjs draft post --pod dev --rig other");
  assert.deepEqual(podReminders(runWith([post]), { pod: "dev", rig: "other", lead: "lead@other" }).post, ["other-duty"]);
  assert.equal(standingRegistrar(runWith([post]), { pod: "dev", rig: "other", lead: "lead@other" }), "openrig-studio");
  assert.deepEqual(journalReminders(runWith([job("node /s/digests.mjs draft journal example")]), { workstream: "example", lead: "lead@other" }), ["other-duty"]);
});

test("a location's front page is found even when it targets another rig", () => {
  const jobs = frontPageReminders(runWith([job("node /s/digests.mjs draft front-page --tz UTC")]));
  assert.equal(jobs.length, 1); assert.equal(jobs[0].target, "lead@other");
});

test("Needs you notes see another rig's active duty and the person's stop", () => {
  const message = "node /s/needs-notes.mjs gather";
  assert.deepEqual(activeReminders(runWith([job(message)])), [{ jobId: "other-duty", target: "lead@other" }]);
  assert.deepEqual(stoppedByPerson(runWith([job(message, { state: "stopped", terminalReason: "operator_stopped" })])), { jobId: "other-duty" });
});

import { it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createFullTestDb, createTestApp } from "./helpers/test-app.js";
import { RigRepository } from "../src/domain/rig-repository.js";

it("current startup selection uses the native terminal builder without resolving an agent spec", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "terminal-selection-")), db = createFullTestDb();
  try {
    fs.writeFileSync(path.join(root, "notes.md"), "terminal startup");
    const repo = new RigRepository(db), rig = repo.createRig("terminal-selection");
    const node = repo.addNode(rig.id, "dev.impl", { runtime: "terminal", cwd: root });
    const recipe = { version: 1, rigRoot: root, rigSpec: { version: "0.2", name: rig.name, pods: [{ id: "dev", label: "Dev", members: [
      { id: "impl", agentRef: "builtin:terminal", runtime: "terminal", profile: "default", cwd: ".", startup: {
        files: [{ path: "notes.md", deliveryHint: "send_text", required: true, appliesOn: ["fresh_start"] }],
        actions: [{ type: "send_text", value: "terminal action", phase: "after_ready", appliesOn: ["fresh_start"], idempotent: true }],
      } },
    ] }] } };
    db.prepare("UPDATE nodes SET launch_recipe_json=? WHERE id=?").run(JSON.stringify(recipe), node.id);
    const { podInstantiator } = createTestApp(db, { podInstantiatorFsOps: { exists: fs.existsSync, readFile: p => fs.readFileSync(p, "utf8") } });
    const out = await podInstantiator.seatStartupSelection(rig.id, node.id);
    expect(out).toMatchObject({ ok: true, files: expect.arrayContaining([expect.objectContaining({ path: "notes.md", absolutePath: path.join(root, "notes.md") })]),
      guidance: [], actions: [expect.objectContaining({ value: "terminal action" })] });
  } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }); }
});


it.each(["claude-code", "codex"])("fresh selection filters startup files under operator-edited %s skill roots", async runtime => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fresh-protected-skills-")), db = createFullTestDb();
  try {
    const agent = path.join(root, "agent"), skill = path.join(agent, "skills", "demo");
    fs.mkdirSync(skill, { recursive: true }); fs.writeFileSync(path.join(skill, "SKILL.md"), "# SKILL\nsource");
    fs.writeFileSync(path.join(agent, "agent.yaml"), `name: protected-test
version: '1.0'
resources:
  skills:
  - id: demo
    path: skills/demo
profiles:
  default:
    uses:
      skills: [demo]
      guidance: []
      subagents: []
      plugins: []
      runtime_resources: []
startup:
  files:
  - path: skills/demo/SKILL.md
    delivery_hint: skill_install
    required: true
`);
    const repo = new RigRepository(db), rig = repo.createRig("protected-selection");
    const node = repo.addNode(rig.id, "dev.impl", { runtime, cwd: root });
    const target = path.join(root, runtime === "codex" ? ".agents" : ".claude", "skills", "demo", "SKILL.md");
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, "operator notes");
    const { ProjectionManifestStore } = await import("../src/domain/projection-manifest-store.js");
    const { hashContent } = await import("../src/domain/conflict-detector.js");
    new ProjectionManifestStore(db).record({ targetPath: target, lastHash: hashContent("previous version"), writtenAt: new Date().toISOString() });
    const recipe = { version: 1, rigRoot: root, rigSpec: { version: "0.2", name: rig.name, pods: [{ id: "dev", label: "Dev", members: [
      { id: "impl", agentRef: "local:agent", runtime, profile: "default", cwd: root },
    ] }] } };
    db.prepare("UPDATE nodes SET launch_recipe_json=? WHERE id=?").run(JSON.stringify(recipe), node.id);
    const { podInstantiator } = createTestApp(db, { podInstantiatorFsOps: { exists: fs.existsSync, readFile: p => fs.readFileSync(p, "utf8") } });
    const out = await podInstantiator.seatStartupSelection(rig.id, node.id);
    expect(out.ok, JSON.stringify(out)).toBe(true);
    if (out.ok) {
      expect(out.files).not.toContainEqual(expect.objectContaining({ path: "skills/demo/SKILL.md" }));
      expect(out.warnings).toContainEqual(expect.stringContaining("operator"));
    }
    expect(fs.readFileSync(target, "utf8")).toBe("operator notes");
  } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

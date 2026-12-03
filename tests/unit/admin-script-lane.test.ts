import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveAdminScriptLane } from "../../scripts/lane/script-lane.js";

const cleanup: string[] = [];

function fixtureRoot() {
  const root = mkdtempSync(join(tmpdir(), "hoardr-admin-lane-"));
  cleanup.push(root);
  mkdirSync(join(root, "env"), { recursive: true });
  writeFileSync(join(root, "env", "dev.env"), "HOARDR_LANE=dev\n");
  writeFileSync(join(root, "env", "prod.env"), "HOARDR_LANE=prod\n");
  return root;
}

afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop()!, { recursive: true, force: true });
});

describe("admin script lane resolution", () => {
  it("defaults to dev without requiring a flag", () => {
    const resolved = resolveAdminScriptLane(["user-1"], fixtureRoot());

    expect(resolved.lane).toBe("dev");
    expect(resolved.args).toEqual(["user-1"]);
    expect(resolved.explicit).toBe(false);
    expect(resolved.env.HOARDR_LANE).toBe("dev");
  });

  it("uses prod only when --prod is explicit", () => {
    const resolved = resolveAdminScriptLane(["user-1", "--prod"], fixtureRoot());

    expect(resolved.lane).toBe("prod");
    expect(resolved.args).toEqual(["user-1"]);
    expect(resolved.explicit).toBe(true);
  });

  it("rejects contradictory lane flags", () => {
    expect(() => resolveAdminScriptLane(["--dev", "--prod"], fixtureRoot())).toThrow(/not both/);
  });
});

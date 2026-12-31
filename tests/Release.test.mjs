import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import config from "../nsh.json" with { type: "json" };
import { releaseVersion } from "../scripts/release-version.mjs";

test("release tags preserve the channel in the archive and use a numeric macOS version", () => {
  for (const suffix of ["", "-alpha.1", "-beta.2", "-rc.10"]) {
    const tag = "v0.12.0" + suffix;
    expect(releaseVersion("push", "refs/tags/" + tag)).toEqual({ tag, version: "0.12.0" });
  }
});

test("manual builds use the app version on branches and the selected version on tags", () => {
  expect(releaseVersion("workflow_dispatch", "refs/heads/main")).toEqual({
    tag: "v" + config.version, version: config.version,
  });
  expect(releaseVersion("workflow_dispatch", "refs/tags/v2.0.1").version).toBe("2.0.1");
});

test("a branch push or malformed release tag cannot select a package version", () => {
  expect(() => releaseVersion("push", "refs/heads/v1.2.3")).toThrow();
  for (const tag of ["v1.2", "v1.2.03", "v1.2.3-rc", "v1.2.3/extra", "v1.2.3;echo"]) {
    expect(() => releaseVersion("push", "refs/tags/" + tag)).toThrow();
  }
});

function draft(tag, { moved = false, exists = false, corrupt = false } = {}) {
  const workflow = Bun.YAML.parse(readFileSync(".github/workflows/release.yml", "utf8"));
  const step = workflow.jobs.draft.steps.find((item) => item.id === "draft");
  const cwd = mkdtempSync(join(tmpdir(), "kavo-draft-"));
  try {
    const archive = "Kavo-" + tag + "-macos-arm64.zip";
    writeFileSync(join(cwd, archive), "package");
    writeFileSync(join(cwd, "BUILD.txt"), "Source: original\n");
    const sums = execFileSync("shasum", ["-a", "256", archive, "BUILD.txt"], { cwd });
    writeFileSync(join(cwd, "SHA256SUMS"), sums);
    if (corrupt) writeFileSync(join(cwd, archive), "modified");
    const fixture = `
      gh() {
        case "$1 $2" in
          "api repos/test/Kavo/commits/tags/$GITHUB_REF_NAME") echo "$TARGET" ;;
          "api --paginate") echo "$EXISTING" ;;
          "release create") echo "$@" ;;
          *) exit 1 ;;
        esac
      }
    `;
    return spawnSync("bash", ["-eo", "pipefail", "-c", fixture + step.run], {
      cwd,
      encoding: "utf8",
      env: {
        PATH: "/usr/bin:/bin", GH_REPO: "test/Kavo", GITHUB_REF_NAME: tag,
        TARGET: moved ? "other" : "original", EXISTING: exists ? tag : "",
      },
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("stable and preview tags create drafts with the verified package", () => {
  const stable = draft("v0.1.0");
  expect(stable.status).toBe(0);
  expect(stable.stdout).toContain("release create v0.1.0 Kavo-v0.1.0-macos-arm64.zip BUILD.txt SHA256SUMS");
  expect(stable.stdout).toContain("--draft");
  expect(stable.stdout).not.toContain("--prerelease");
  const preview = draft("v1.2.3-rc.1");
  expect(preview.status).toBe(0);
  expect(preview.stdout).toContain("--draft");
  expect(preview.stdout).toContain("--prerelease");
});

test("moved tags, existing releases and damaged packages stop before release creation", () => {
  for (const fault of [{ moved: true }, { exists: true }, { corrupt: true }]) {
    const result = draft("v1.2.3", fault);
    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toContain("release create");
  }
});

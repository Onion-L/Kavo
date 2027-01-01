import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

test("macOS packaging passes the executable first to lipo and rejects an Intel-only app", () => {
  const tools = process.env.KAVO_DMG_PREFLIGHT;
  const fixture = `
    rustc() { echo fixture; }
    nsh() {
      if [[ "$1" == --version ]]; then echo fixture; return; fi
      local app="\${!#}/Kavo.app"
      local plist="$app/Contents/Info.plist"
      mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
      cp /System/Library/CoreServices/CoreTypes.bundle/Contents/Resources/GenericApplicationIcon.icns "$app/Contents/Resources/AppIcon.icns"
      plutil -create xml1 "$plist"
      plutil -insert CFBundleExecutable -string Kavo "$plist"
      plutil -insert CFBundleIdentifier -string app.kavo.desktop "$plist"
      plutil -insert CFBundleShortVersionString -string "$VERSION" "$plist"
      plutil -insert CFBundleVersion -string "$GITHUB_RUN_NUMBER" "$plist"
      echo 'int main(void) {return 0;}' | xcrun clang -arch "$ARCH" -x c - -o "$app/Contents/MacOS/Kavo"
      codesign --force --sign - "$app"
    }
    lipo() {
      [[ -f "$1" ]] || { echo "Expected the input file before -verify_arch" >&2; return 1; }
      touch "$RUNNER_TEMP/checked-arch"
      command lipo "$@"
    }
    source "$0"
  `;
  for (const arch of ["arm64", "x86_64"]) {
    const cwd = mkdtempSync(join(tmpdir(), "kavo package-"));
    try {
      if (tools) symlinkSync(tools, join(cwd, "dmg-tools"));
      const result = spawnSync("bash", ["-c", fixture, "scripts/package-macos.sh"], {
        env: {
          PATH: process.env.PATH, HOME: cwd, RUNNER_TEMP: cwd, ARCH: arch,
          GITHUB_EVENT_NAME: tools ? "workflow_dispatch" : "push",
          GITHUB_RUN_NUMBER: "1", TAG: "v0.1.0", VERSION: "0.1.0",
        },
      });
      expect(result.status, result.stderr.toString()).toBe(arch === "arm64" ? 0 : 1);
      expect(existsSync(join(cwd, "checked-arch"))).toBe(true);
      expect(existsSync(join(cwd, "release/SHA256SUMS"))).toBe(arch === "arm64");
      expect(existsSync(join(cwd, "release/Kavo-v0.1.0-macos-arm64.dmg"))).toBe(!!tools && arch === "arm64");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
}, 90000);

test("DMG verification prepares an empty read-only mount and ejects on invalid contents", () => {
  execFileSync("python3", ["-I", "-c", `
import runpy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch

with patch.dict("sys.modules", {"dmgbuild": Mock(), "ds_store": Mock()}):
    verify = runpy.run_path("scripts/dmg/build.py")["verify"]

with TemporaryDirectory() as directory, patch("subprocess.run") as run:
    mount = Path(directory) / "mounted"
    def diskutil(args, **options):
        if args[1] == "image":
            assert "--readOnly" in args and "--nobrowse" in args
            assert args[args.index("--mountPoint") + 1] == mount
            assert mount.is_dir() and not any(mount.iterdir()), "missing or occupied DMG mount point"
    run.side_effect = diskutil
    with TestCase().assertRaises(FileNotFoundError):
        verify("fixture.dmg", mount)
    run.assert_called_with(["diskutil", "eject", mount], check=True)
`]);
});

const release = Bun.YAML.parse(readFileSync(".github/workflows/release.yml", "utf8"));
const ci = Bun.YAML.parse(readFileSync(".github/workflows/ci.yml", "utf8"));

function ciStep(step, responses) {
  const root = mkdtempSync(join(tmpdir(), "kavo-ci-"));
  try {
    for (const [index, value] of responses.entries()) writeFileSync(join(root, String(index)), JSON.stringify(value));
    const result = spawnSync("bash", ["-eo", "pipefail", "-c", `
      gh() {
        local file
        for file in [0-9]; do
          test -f "$file" || return 1
          cat "$file"
          rm "$file"
          return
        done
      }
      sleep() { true; }
      ${step.run}
    `], {
      cwd: root, encoding: "utf8", stdio: ["ignore", "ignore", "pipe"],
      env: {
        PATH: process.env.PATH, GITHUB_OUTPUT: "output", GITHUB_REPOSITORY: "test/Kavo",
        GITHUB_SHA: "commit", CI_RUN: "123",
      },
    });
    const output = join(root, "output");
    return { status: result.status, stderr: result.stderr, output: existsSync(output) ? readFileSync(output, "utf8").trim() : "" };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const mainRun = {
  id: 123, event: "push", path: ".github/workflows/ci.yml", head_repository: { full_name: "test/Kavo" },
  head_branch: "main", head_sha: "commit", status: "completed", conclusion: "success",
};

test("release only reuses this repository's main push CI for the exact source commit", () => {
  const find = release.jobs.resolve.steps.find((step) => step.id === "ci");
  const select = (...runs) => {
    const result = ciStep(find, [{ workflow_runs: runs }]);
    expect(result.status, result.stderr).toBe(0);
    return result.output;
  };
  expect(select(mainRun)).toBe("run=123");
  expect(select({ ...mainRun, status: "in_progress", conclusion: null })).toBe("run=123");
  expect(select()).toBe("run=");
  expect(ciStep(find, []).output).toBe("run=");
  expect(ciStep(find, [{ workflow_runs: [{ ...mainRun, conclusion: "failure" }] }]).status).not.toBe(0);
  for (const change of [
    { event: "pull_request" }, { head_branch: "topic" }, { head_sha: "other" },
    { head_repository: { full_name: "fork/Kavo" } }, { path: ".github/workflows/release.yml" },
  ]) expect(select({ ...mainRun, ...change })).toBe("run=");
  expect(release.jobs.check.uses).toBe("./.github/workflows/ci.yml");
  expect(release.jobs.check.if).toBe("needs.resolve.outputs.run == ''");
  expect(release.jobs.build.needs).toEqual(["resolve", "check"]);
  expect(release.jobs.build.if).toContain("needs.check.result == 'success'");
  expect(release.jobs.build.with.ci_run).toBe("${{ needs.resolve.outputs.run }}");
  const steps = ci.jobs.check.steps;
  expect(steps.find((step) => step.run === "bun run check").if).toBe("${{ !inputs.package }}");
  expect(steps.find((step) => step.uses?.startsWith("actions/cache@")).if).toBe("${{ !inputs.package }}");
});

test("release verifies pending main CI before upload and blocks failed checks", () => {
  const steps = ci.jobs.check.steps;
  const gate = steps.find((step) => step.id === "verify_ci");
  const pending = { ...mainRun, status: "in_progress", conclusion: null };
  const passed = ciStep(gate, [pending, mainRun]);
  expect(passed.status, passed.stderr).toBe(0);
  for (const conclusion of ["cancelled", "failure", "skipped", "timed_out"]) {
    expect(ciStep(gate, [pending, { ...mainRun, conclusion }]).status).not.toBe(0);
  }
  expect(ciStep(gate, []).status).not.toBe(0);
  expect(ciStep(gate, [{ ...mainRun, head_sha: "other" }]).status).not.toBe(0);
  expect(ciStep(gate, [{ ...mainRun, id: 321 }]).status).not.toBe(0);
  expect(steps.indexOf(gate)).toBeLessThan(steps.findIndex((s) => s.uses?.startsWith("actions/upload-artifact")));
  expect(steps.findIndex((s) => s.env?.KAVO_DMG_PREFLIGHT)).toBeGreaterThan(-1);
  expect(steps.findIndex((s) => s.env?.KAVO_DMG_PREFLIGHT)).toBeLessThan(steps.findIndex((s) => s.run === "bash scripts/package-macos.sh"));
});

test("only a tag push that passed signing and notarization can publish", () => {
  const { build, sign, publish } = release.jobs;
  expect(release.on.push).toEqual({ tags: ["v[0-9]*"] });
  expect(build.secrets).toBeUndefined();
  expect(sign.needs).toBe("build");
  expect(sign.if).toContain("needs.build.result == 'success' && github.event_name == 'push'");
  expect(sign.environment).toBe("macos-release");
  expect(publish.needs).toBe("sign");
  expect(publish.if).toContain("needs.sign.result == 'success' && github.event_name == 'push'");
  const output = sign.steps.at(-1).with.name;
  expect(output).not.toBe(sign.steps.find((s) => s.uses?.startsWith("actions/download-artifact")).with.name);
  expect(publish.steps[0].with.name).toBe(output);
});

function sign(fault) {
  const step = release.jobs.sign.steps.find((item) => item.env?.APPLE_CERTIFICATE_BASE64);
  const cwd = mkdtempSync(join(tmpdir(), "kavo-sign-"));
  const archive = "Kavo-v0.1.0-alpha.1-macos-arm64.zip";
  const image = archive.replace(".zip", ".dmg");
  const input = join(cwd, "release");
  const output = join(cwd, "notarized");
  try {
    mkdirSync(join(cwd, "dmg-tools/bin"), { recursive: true });
    writeFileSync(join(cwd, "dmg-tools/bin/python"), `#!/bin/bash
      set -eu
      test "$1" = -I
      test -f "$2"
      test -f "$3/ticket"
      test "$(umask)" = 0022
      echo image > "$4"
    `, { mode: 0o755 });
    mkdirSync(join(input, "Kavo.app/Contents"), { recursive: true });
    writeFileSync(join(input, "Kavo.app/Contents/Info.plist"), '{"CFBundleIdentifier":"app.kavo.desktop"}');
    execFileSync("ditto", ["-c", "-k", "--keepParent", "Kavo.app", archive], { cwd: input });
    writeFileSync(join(input, "BUILD.txt"), "Kavo v0.1.0-alpha.1 (build 1), macOS arm64, ad hoc signed\nSource: original\n");
    writeFileSync(join(input, "SHA256SUMS"), execFileSync("shasum", ["-a", "256", archive, "BUILD.txt"], { cwd: input }));
    const fixture = `
      security() {
        case "$1" in
          create-keychain) touch "$keychain" ;;
          set-keychain-settings|unlock-keychain|set-key-partition-list) test -f "$keychain" ;;
          import) test -s "$2" && touch "$RUNNER_TEMP/imported" ;;
          list-keychains)
            test "$*" = "list-keychains -d user -s $keychain"
            test -f "$keychain"
            touch "$RUNNER_TEMP/searchable" ;;
          find-identity)
            test -f "$RUNNER_TEMP/imported"
            if [[ "$*" != *"$keychain" ]] && [[ ! -f "$RUNNER_TEMP/searchable" || "$FAULT" == hidden ]]; then
              return 0
            fi
            echo '1) AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA "Developer ID Application: Test (TEAM)"' ;;
          delete-keychain) touch "$RUNNER_TEMP/deleted" ;;
          *) exit 1 ;;
        esac
      }
      bash() (
        test "$1" = scripts/sign-macos.sh
        test "$2" = "$keychain"
        source "$GITHUB_WORKSPACE/$1" "$2"
      )
      codesign() {
        if [[ "$1" == --verify ]]; then return; fi
        if [[ ! -f "$RUNNER_TEMP/searchable" ]]; then
          echo "no identity found" >&2
          exit 1
        fi
        [[ "$*" == *"--timestamp --sign AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"* ]]
        if [[ "$*" == *.dmg ]]; then
          [[ "$*" == *"--identifier app.kavo.desktop.dmg"* ]]
          touch "$RUNNER_TEMP/dmg-signed"
        else
          [[ "$*" == *"--options runtime"* ]]
          touch "$RUNNER_TEMP/signed"
        fi
      }
      xcrun() {
        case "$1 $2" in
          "notarytool store-credentials") test "$5" = "$keychain" ;;
          "notarytool submit")
            test -f "$RUNNER_TEMP/signed"
            test -s "$3"
            if [[ "$3" == *.dmg ]]; then
              test -f "$RUNNER_TEMP/dmg-signed"
              echo "{\\"id\\":\\"image-id\\",\\"status\\":\\"$DMG_RESULT\\"}"
            else
              echo "{\\"id\\":\\"example\\",\\"status\\":\\"$RESULT\\"}"
            fi ;;
          "stapler staple")
            if [[ "$3" == *.dmg ]]; then echo ticket >> "$3"; else touch "$3/ticket"; fi ;;
          "stapler validate")
            if [[ "$3" == *.dmg ]]; then
              grep -qx ticket "$3"
              test "$FAULT" != invalid-dmg-ticket
            else
              test -f "$3/ticket"
              test "$FAULT" != invalid-ticket
            fi ;;
          *) exit 1 ;;
        esac
      }
      spctl() {
        if [[ "$*" == *.dmg ]]; then
          [[ "$*" == *"--type open --context context:primary-signature"* ]]
          test "$FAULT" != dmg-denied
        else
          test "$FAULT" != denied
        fi
      }
    `;
    const result = spawnSync("bash", ["-eo", "pipefail", "-c", fixture + step.run], {
      cwd,
      env: {
        PATH: "/usr/bin:/bin", RUNNER_TEMP: cwd, GITHUB_REF_NAME: "v0.1.0-alpha.1", GITHUB_RUN_NUMBER: "1",
        GITHUB_WORKSPACE: process.cwd(), GITHUB_SHA: "original", APPLE_TEAM_ID: fault === "identity" ? "OTHER" : "TEAM",
        APPLE_CERTIFICATE_BASE64: "Zml4dHVyZQ==", APPLE_CERTIFICATE_PASSWORD: "fixture",
        APPLE_ID: "fixture", APPLE_APP_SPECIFIC_PASSWORD: "fixture",
        DMG_RESULT: fault === "dmg-rejected" ? "Invalid" : "Accepted",
        RESULT: fault === "rejected" ? "Invalid" : "Accepted", FAULT: fault,
      },
    });
    expect(existsSync(join(cwd, "deleted"))).toBe(true);
    if (!fault) {
      expect(result.status, result.stderr.toString()).toBe(0);
      expect(readFileSync(join(output, "BUILD.txt"), "utf8")).toContain("Notarization: example");
      expect(readFileSync(join(output, "BUILD.txt"), "utf8")).toContain("DMG notarization: image-id");
      expect(readFileSync(join(output, "SHA256SUMS"), "utf8")).toContain(image);
      execFileSync("shasum", ["-a", "256", "-c", "SHA256SUMS"], { cwd: output });
    } else {
      expect(result.status).not.toBe(0);
      if (fault === "identity" || fault === "hidden") expect(existsSync(join(cwd, "signed"))).toBe(false);
      expect(existsSync(join(output, "SHA256SUMS"))).toBe(false);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("signing requires a searchable team identity and cleans up after success or failure", () => {
  for (const fault of ["", "identity", "hidden"]) sign(fault);
});

test("both the app and the DMG must pass notarization, stapling and Gatekeeper before checksums", () => {
  for (const fault of ["rejected", "invalid-ticket", "denied", "dmg-rejected", "invalid-dmg-ticket", "dmg-denied"]) sign(fault);
});

function publish(tag, { moved = false, exists = false, corrupt, unsigned = false, missingTicket = false } = {}) {
  const step = release.jobs.publish.steps.find((item) => item.id === "publish");
  const cwd = mkdtempSync(join(tmpdir(), "kavo-publish-"));
  try {
    const archive = "Kavo-" + tag + "-macos-arm64.zip";
    const image = "Kavo-" + tag + "-macos-arm64.dmg";
    writeFileSync(join(cwd, archive), "package");
    writeFileSync(join(cwd, image), "image");
    const signing = unsigned ? "ad hoc signed" : "Developer ID signed and notarized";
    const ticket = missingTicket ? "" : "DMG notarization: image-id\n";
    writeFileSync(join(cwd, "BUILD.txt"), `Kavo ${tag} (build 1), macOS arm64, ${signing}\nSource: original\nNotarization: example\n${ticket}`);
    const sums = execFileSync("shasum", ["-a", "256", archive, image, "BUILD.txt"], { cwd });
    writeFileSync(join(cwd, "SHA256SUMS"), sums);
    if (corrupt) writeFileSync(join(cwd, corrupt === "zip" ? archive : image), "modified");
    const fixture = `
      gh() {
        case "$1 $2" in
          "api repos/test/Kavo/commits/refs/tags/$GITHUB_REF_NAME") echo "$TARGET" ;;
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

test("stable tags publish the verified package as a regular release", () => {
  const stable = publish("v0.1.0");
  expect(stable.status).toBe(0);
  expect(stable.stdout).toContain("release create v0.1.0 Kavo-v0.1.0-macos-arm64.dmg Kavo-v0.1.0-macos-arm64.zip BUILD.txt SHA256SUMS");
  expect(stable.stdout).toContain("--verify-tag");
  expect(stable.stdout).not.toContain("--draft");
  expect(stable.stdout).not.toContain("--prerelease");
});

test("alpha, beta and rc tags publish immediately as prereleases", () => {
  for (const tag of ["v0.1.0-alpha.5", "v1.2.3-beta.2", "v2.0.0-rc.10"]) {
    const preview = publish(tag);
    expect(preview.status).toBe(0);
    expect(preview.stdout).toContain(`release create ${tag} Kavo-${tag}-macos-arm64.dmg Kavo-${tag}-macos-arm64.zip BUILD.txt SHA256SUMS`);
    expect(preview.stdout).toContain("--verify-tag");
    expect(preview.stdout).not.toContain("--draft");
    expect(preview.stdout).toContain("--prerelease");
  }
});

test("moved tags, existing releases, ad hoc and damaged packages stop before release creation", () => {
  for (const fault of [{ moved: true }, { exists: true }, { corrupt: "zip" }, { corrupt: "dmg" }, { unsigned: true }, { missingTicket: true }]) {
    const result = publish("v1.2.3", fault);
    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toContain("release create");
  }
});

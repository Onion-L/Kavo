import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  const fixture = `
    rustc() { echo fixture; }
    nsh() {
      if [[ "$1" == --version ]]; then echo fixture; return; fi
      local app="\${!#}/Kavo.app"
      local plist="$app/Contents/Info.plist"
      mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
      echo icon > "$app/Contents/Resources/AppIcon.icns"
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
      const result = spawnSync("bash", ["-c", fixture, "scripts/package-macos.sh"], {
        env: {
          PATH: process.env.PATH, HOME: cwd, RUNNER_TEMP: cwd, ARCH: arch,
          GITHUB_EVENT_NAME: "push", GITHUB_RUN_NUMBER: "1", TAG: "v0.1.0", VERSION: "0.1.0",
        },
      });
      expect(result.status, result.stderr.toString()).toBe(arch === "arm64" ? 0 : 1);
      expect(existsSync(join(cwd, "checked-arch"))).toBe(true);
      expect(existsSync(join(cwd, "release/SHA256SUMS"))).toBe(arch === "arm64");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
}, 30000);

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

test("only a tag build that passed signing and notarization can reach the draft", () => {
  const workflow = Bun.YAML.parse(readFileSync(".github/workflows/release.yml", "utf8"));
  const { build, sign, draft } = workflow.jobs;
  expect(build.secrets).toBeUndefined();
  expect(sign.needs).toBe("build");
  expect(sign.if).toBe("github.event_name == 'push'");
  expect(sign.environment).toBe("macos-release");
  expect(draft.needs).toBe("sign");
  const output = sign.steps.at(-1).with.name;
  expect(output).not.toBe(sign.steps.find((s) => s.uses?.startsWith("actions/download-artifact")).with.name);
  expect(draft.steps[0].with.name).toBe(output);
});

function sign(fault) {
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
      umask 077
      security() { echo '1) AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA "Developer ID Application: Test (TEAM)"'; }
      codesign() {
        if [[ "$1" == --verify ]]; then return; fi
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
    const result = spawnSync("bash", ["-c", fixture + readFileSync("scripts/sign-macos.sh", "utf8"), "sign", "test.keychain"], {
      cwd,
      env: {
        PATH: "/usr/bin:/bin", RUNNER_TEMP: cwd, GITHUB_REF_NAME: "v0.1.0-alpha.1", GITHUB_RUN_NUMBER: "1",
        GITHUB_WORKSPACE: process.cwd(), GITHUB_SHA: "original", APPLE_TEAM_ID: fault === "identity" ? "OTHER" : "TEAM",
        DMG_RESULT: fault === "dmg-rejected" ? "Invalid" : "Accepted",
        RESULT: fault === "rejected" ? "Invalid" : "Accepted", FAULT: fault,
      },
    });
    if (!fault) {
      expect(result.status, result.stderr.toString()).toBe(0);
      expect(readFileSync(join(output, "BUILD.txt"), "utf8")).toContain("Notarization: example");
      expect(readFileSync(join(output, "BUILD.txt"), "utf8")).toContain("DMG notarization: image-id");
      expect(readFileSync(join(output, "SHA256SUMS"), "utf8")).toContain(image);
      execFileSync("shasum", ["-a", "256", "-c", "SHA256SUMS"], { cwd: output });
    } else {
      expect(result.status).not.toBe(0);
      expect(existsSync(join(output, "SHA256SUMS"))).toBe(false);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("both the app and the DMG must pass notarization, stapling and Gatekeeper before checksums", () => {
  for (const fault of ["", "identity", "rejected", "invalid-ticket", "denied", "dmg-rejected", "invalid-dmg-ticket", "dmg-denied"]) sign(fault);
});

function draft(tag, { moved = false, exists = false, corrupt, unsigned = false, missingTicket = false } = {}) {
  const workflow = Bun.YAML.parse(readFileSync(".github/workflows/release.yml", "utf8"));
  const step = workflow.jobs.draft.steps.find((item) => item.id === "draft");
  const cwd = mkdtempSync(join(tmpdir(), "kavo-draft-"));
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

test("stable and preview tags create drafts with the verified package", () => {
  const stable = draft("v0.1.0");
  expect(stable.status).toBe(0);
  expect(stable.stdout).toContain("release create v0.1.0 Kavo-v0.1.0-macos-arm64.dmg Kavo-v0.1.0-macos-arm64.zip BUILD.txt SHA256SUMS");
  expect(stable.stdout).toContain("--draft");
  expect(stable.stdout).not.toContain("--prerelease");
  const preview = draft("v1.2.3-rc.1");
  expect(preview.status).toBe(0);
  expect(preview.stdout).toContain("--draft");
  expect(preview.stdout).toContain("--prerelease");
});

test("moved tags, existing releases, ad hoc and damaged packages stop before release creation", () => {
  for (const fault of [{ moved: true }, { exists: true }, { corrupt: "zip" }, { corrupt: "dmg" }, { unsigned: true }, { missingTicket: true }]) {
    const result = draft("v1.2.3", fault);
    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toContain("release create");
  }
});

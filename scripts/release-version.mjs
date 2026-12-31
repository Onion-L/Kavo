import config from "../nsh.json" with { type: "json" };

export function releaseVersion(event, ref) {
  const tag = ref.startsWith("refs/tags/") ? ref.slice("refs/tags/".length)
    : event === "workflow_dispatch" ? "v" + config.version : "";
  const match = /^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(?:-(?:alpha|beta|rc)\.[1-9]\d*)?$/.exec(tag);
  if (!match) throw new Error("Expected a release tag like v1.2.3 or v1.2.3-rc.1");
  return { tag, version: match[1] };
}

if (import.meta.main) {
  const { tag, version } = releaseVersion(process.env.GITHUB_EVENT_NAME, process.env.GITHUB_REF);
  console.log("tag=" + tag);
  console.log("version=" + version);
}

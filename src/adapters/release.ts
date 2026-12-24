import { descriptors } from "../domain/release.js";
import { createHash } from "node:crypto";
export function inspectBundle(
  edition: "manual" | "directory" | "core",
  expected: Record<string, string>,
  files: Record<string, Uint8Array>,
) {
  const names = Object.keys(files);
  if (
    !names.length ||
    names.length > 512 ||
    names.length !== Object.keys(expected).length
  )
    return false;
  if (
    !["core", "manual", "directory"].includes(edition) ||
    !names.includes("LICENSE") ||
    !names.includes("README.md") ||
    !names.every((n) => {
      const data = files[n];
      return (
        data instanceof Uint8Array && data.length > 0 && data.length <= 2000000
      );
    })
  )
    return false;
  if (edition !== "directory") {
    const required = [
      "dist/domain/evaluation.js",
      "dist/cli.js",
      "scripts/plugins.mjs",
      "scripts/signed-range.mjs",
      "scripts/tour.mjs",
      "SECURITY.md",
      "PRIVACY.md",
      "dist/index.js",
      "dist/application/review.js",
      "dist/application/harness.js",
      "package.json",
      "NOTICE.md",
      "contracts/capabilities.v1.json",
    ];
    if (edition === "manual") required.push("package-lock.json");
    if (!required.every((n) => names.includes(n))) return false;
  } else {
    const selected = Object.entries(descriptors).filter(([n]) =>
      names.includes(n),
    );
    if (selected.length !== 1) return false;
    const [name, schema] = selected[0]!;
    const roles = ["discover", "plan", "implement", "review", "deliver"];
    const extra =
      name === "plugin.json"
        ? "rules/review.md"
        : name === ".claude-plugin/plugin.json"
          ? "commands/status.md"
          : undefined;
    if (
      names.length !== 3 + roles.length + Number(Boolean(extra)) ||
      (extra && !names.includes(extra))
    )
      return false;
    for (const role of roles) {
      const path = "skills/ots-" + role + "/SKILL.md";
      if (!names.includes(path)) return false;
      const header = new TextEncoder().encode(
        "---\nname: ots-" + role + "\ndescription: ",
      );
      const skill = files[path]!;
      if (!header.every((byte, i) => skill[i] === byte)) return false;
    }
    const raw = files[name];
    if (!(raw instanceof Uint8Array) || raw.length > 8192) return false;
    try {
      const source = new TextDecoder("utf-8", { fatal: true }).decode(raw);
      const parsed = JSON.parse(source);
      if (
        !schema.safeParse(parsed).success ||
        source !== JSON.stringify(parsed, null, 2) + "\n"
      )
        return false;
    } catch {
      return false;
    }
  }
  const all = new Set(names.map((n) => n.toLowerCase()));
  if (all.size !== names.length) return false;
  return names.every((n) => {
    if (
      !Object.hasOwn(expected, n) ||
      n.length > 240 ||
      !n
        .split("/")
        .every(
          (s, i, parts) =>
            (s === ".devcontainer" &&
              i === 0 &&
              (n === ".devcontainer/devcontainer.json" ||
                n === ".devcontainer/setup.mjs")) ||
            (!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s) &&
              !all.has(parts.slice(0, i).join("/").toLowerCase()) &&
              /^(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*|\.cursor-plugin|\.claude-plugin|\.codex-plugin|\.agents|\.nvmrc|\.gitignore|\.github)$/.test(
                s,
              ) &&
              !s.endsWith(".")),
        ) ||
      /\.(map|log|sqlite)$/i.test(n)
    )
      return false;
    return createHash("sha256").update(files[n]!).digest("hex") === expected[n];
  });
}

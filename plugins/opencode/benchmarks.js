// Board adapters normalize public results. No evaluation, billing or host access.
import { live, terminal, swe } from "./identities.js";

export const sources = {
  live: "https://livebench.ai/data/20261216/table.csv",
  terminal: "https://www.tbench.ai/?version=4.1",
  swe: "https://raw.githubusercontent.com/SWE-bench/swe-bench.github.io/master/data/leaderboards.json",
};
const metrics = [
  "long_agentic",
  "reasoning",
  "coding",
  "browser",
  "data_analysis",
  "research",
  "design",
];
const byRole = {
  product: "research",
  technology: "reasoning",
  engineering: "coding",
  ux: "browser",
  "design-system": "design",
  accessibility: "browser",
  i18n: "research",
  architecture: "reasoning",
  documentation: "research",
  "agent-guidance": "long_agentic",
  security: "coding",
  qa: "coding",
  platform: "terminal",
  integration: "long_agentic",
};
function check(ok) {
  if (!ok) throw Error("Invalid public benchmark");
}
function add(board, ids, model, value) {
  check(Number.isFinite(value) && value >= 0 && value <= 100);
  for (const id of ids ?? []) {
    check(!board.scores.has(id));
    board.scores.set(id, { value, model });
  }
}
function group(name, release, metric, agent) {
  return { name, release, metric, agent, scores: new Map() };
}
function liveBench(text) {
  const [header, ...rows] = text.trim().split(/\r?\n/);
  check(header === ["model", ...metrics].join(","));
  const boards = metrics.map((metric) =>
    group(
      "LiveBench",
      "20261216",
      metric,
      "highest published effort with documented exceptions",
    ),
  );
  const seen = new Set();
  for (const row of rows) {
    const [model, ...cells] = row.split(",");
    check(model && !seen.has(model) && cells.length === metrics.length);
    seen.add(model);
    cells.forEach((v, i) => {
      if (v === "" || v === "n/a") return;
      check(/^\d{1,3}(?:\.\d+)?$/.test(v));
      add(boards[i], live.get(model), model, Number(v));
    });
  }
  return boards;
}
function terminalBench(text) {
  // Decode public board data only. Never evaluate remote scripts.
  const chunks = [
    ...text.matchAll(
      /<script[^>]*>self\.__next_f\.push\((\[1,".*?"\])\)<\/script>/gs,
    ),
  ];
  const lines = chunks
    .map((m) => JSON.parse(m[1])[1])
    .join("")
    .split("\n");
  const line = lines.find((x) => /^\w+:\{"leaderboard":\{/.test(x));
  check(line);
  const { leaderboard: b, rows } = JSON.parse(
    line.slice(line.indexOf(":") + 1),
  );
  check(
    b.package === "terminal-bench/terminal-bench" &&
      b.visibility === "public" &&
      b.name === "4-1-0" &&
      b.id === "947c0b13-1d0f-43e0-bd7b-7e5d8c16187a",
  );
  const boards = new Map(
    ["Codex", "Claude Code"].map((a) => [
      a,
      group("Terminal-Bench", "4.1", "terminal", a + " max"),
    ]),
  );
  for (const { metadata: m, metrics: v, status, leaderboard_id } of rows) {
    check(leaderboard_id === b.id);
    const board = boards.get(m.agent_display?.label);
    if (
      !board ||
      status !== "display" ||
      m.is_router ||
      m.reasoning_effort !== "max"
    )
      continue;
    const model = m.model_org?.label + " / " + m.model_display?.label;
    check(
      v.n_trials === 330 &&
        Number.isInteger(v.successes) &&
        Math.abs(v.accuracy - (v.successes * 100) / 330) <= 0.0051,
    );
    add(board, terminal.get(model), model, v.accuracy);
  }
  return [...boards.values()];
}
function sweBench(text) {
  const boards = JSON.parse(text).leaderboards.filter(
    (x) => x.name === "Verified",
  );
  check(boards.length === 1);
  const board = group(
    "SWE-bench",
    "Verified",
    "bugfix",
    "mini-SWE-agent 2.0.0 high",
  );
  for (const row of boards[0].results) {
    if (
      row.agent !== "mini-SWE-agent" ||
      row["mini-swe-agent_version"] !== "2.0.0" ||
      row.reasoning_effort !== "high" ||
      row.checked === false
    )
      continue;
    const models = row.tags.filter((t) => t.startsWith("Model: "));
    const attempts = row.tags.filter((t) => t.startsWith("System: Attempts"));
    if (
      models.length !== 1 ||
      attempts.length !== 1 ||
      attempts[0] !== "System: Attempts - 1"
    )
      continue;
    const id = models[0].slice(7);
    add(board, swe.get(id), id, row.resolved);
  }
  return [board];
}
export function parseBoards(source, text) {
  const boards = { live: liveBench, terminal: terminalBench, swe: sweBench }[
    source
  ](text);
  check(boards.every((b) => b.scores.size > 0));
  return boards;
}
export function selectBoard(boards, agent, task, now) {
  const role = agent.split("-").slice(2).join("-");
  const metric = task.benchmark ?? byRole[role];
  const fresh = (boards ?? []).filter((b) => {
    const age = now - Date.parse(b.fetchedAt);
    return b.scores instanceof Map && age >= 0 && age <= 30 * 86400000;
  });
  const choices = fresh.filter((b) => b.metric === metric);
  // The task chooses the comparison group. Never compare different harnesses.
  if (metric === "terminal") {
    if (task.terminalAgent != null)
      return choices.find((b) => b.agent === task.terminalAgent);
    const terminal =
      choices.find((b) => b.agent === "Claude Code max") ?? choices[0];
    return (
      terminal ??
      (task.benchmark
        ? undefined
        : fresh.find((b) => b.metric === "long_agentic"))
    );
  }
  if (!task.benchmark && metric === "coding" && !choices.length)
    return fresh.find((b) => b.metric === "bugfix");
  return choices.length === 1 ? choices[0] : undefined;
}

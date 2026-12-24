import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  draftPin,
  openDraft,
  matchesDraft,
  discover,
  recommend,
  journey,
  journeyChecks,
  blindSheet,
  annotate,
} from "../dist/index.js";
const a = "a".repeat(64);
const system = {
  granted: true,
  renderer: "react-vite",
  installed: "v1",
  approved: "v1",
  exported: true,
  tokens: true,
  styles: true,
  stories: true,
  compatible: true,
  deprecated: false,
  fit: "exact",
};
const request = {
  renderer: "react-vite",
  system: null,
  candidates: [],
  decision: null,
};
const states = Object.fromEntries(journeyChecks.map((k) => [k, true]));
const ui = {
  revision: a,
  tokens: "v2",
  components: "v1",
  states: "v1",
  deprecated: false,
  compatible: true,
  rendered: true,
  checks: states,
};
const draft = () =>
  JSON.parse(
    readFileSync(new URL("../examples/discovery.json", import.meta.url)),
  );
const current = (d) => ({
  tenant: d.tenant,
  revision: d.revision,
  brandVersion: d.brand?.version ?? null,
  pin: draftPin(d),
  granted: true,
  isolated: true,
});
const open = (d) => {
  const access = current(d);
  return openDraft(d, () => access);
};
const visible = (files, text) =>
  [files.docx, files.pdf].map((b) => b.includes(text));
const sheet = {
  family: "example",
  origin: "fixture",
  reason: "calibration",
  language: "en",
  intended: "Check the booking.",
  events: ["Requested a slot."],
  evidence: a,
  failedAt: null,
  rubric: a,
};
describe("discovery cases from 1", () => {
  it("P07-01 Given an approved local catalog, when starting UI work, then reuse comes first", () => {
    // Given
    const input = { ...request, system };
    // When
    const result = recommend(input);
    // Then
    assert.equal(result.action, "reuse");
    assert.equal(result.install, false);
  });
  it("P07-02 Given a Flutter project without a catalog, when advising on isolated previews, then a theme example is offered", () => {
    // Given
    const input = { ...request, renderer: "flutter" };
    // When
    const result = recommend(input);
    // Then
    assert.equal(result.tool, "Widgetbook");
    assert.match(result.reason, /theme/);
  });
  it("P07-03 Given an API change, when selecting UI guidance, then no setup is suggested", () => {
    // Given
    const input = { ...request, renderer: "api" };
    // When
    const result = recommend(input);
    // Then
    assert.equal(result.action, "omit");
    assert.equal(result.install, false);
  });
  it("P07-04 Given an incompatible renderer, when checking an installed package, then migration is withheld", () => {
    // Given
    const input = { ...request, system: { ...system, renderer: "flutter" } };
    // When
    const result = recommend(input);
    // Then
    assert.equal(result.action, "hold");
    assert.equal(result.install, false);
  });
  it("P07-05 Given a keyboard failure, when all static checks pass, then the rendered journey still blocks", () => {
    // Given
    const input = { ...ui, checks: { ...states, keyboard: false } };
    // When
    const result = journey(input, a);
    // Then
    assert.equal(result, "block");
  });
  it("P07-06 Given a discovery outcome, when preparing scope before plan approval, then a draft is offered", () => {
    // Given
    const scope = draft().scope;
    // When
    const result = discover(scope, "interaction");
    // Then
    assert.equal(result.offerDraft, true);
    assert.equal(result.ready, true);
    assert.equal(result.artifact, "prototype");
    assert.equal(result.price, null);
  });
  it("P07-07 Given an approved supplier, when previewing, then its identity is visible", () => {
    // Given
    const p = open(draft());
    // When
    const result = p.preview();
    // Then
    assert.equal(result.customer.supplier, "Harbor Studio");
    assert.equal(result.customer.internal, undefined);
  });
  it("P07-08 Given no brand, when rendering, then a neutral draft is returned", () => {
    // Given
    const p = open({ ...draft(), brand: null });
    // When
    const result = p.export();
    // Then
    assert.deepEqual(visible(result, "Scope proposal"), [true, true]);
    assert.deepEqual(visible(result, "Harbor Studio"), [false, false]);
  });
  it("P07-09 Given two suppliers, when switching organizations, then no prior supplier appears", () => {
    // Given
    open(draft()).export();
    const d = draft();
    d.brand.supplier = "Spruce Workshop";
    d.brand.mark = "SW";
    d.tenant = d.brand.tenant = "spruce";
    // When
    const result = open(d).export();
    // Then
    assert.deepEqual(visible(result, "Harbor Studio"), [false, false]);
    assert.deepEqual(visible(result, "Spruce Workshop"), [true, true]);
  });
  it("P07-10 Given no rate, when exporting, then both outputs clearly declare unpriced status", () => {
    // Given
    const p = open(draft());
    // When
    const result = p.export();
    // Then
    assert.deepEqual(visible(result, "UNPRICED DRAFT"), [true, true]);
  });
  it("P07-11 Given many phases, when exporting the complete scope, then every deliverable remains in both formats", () => {
    // Given
    const d = draft();
    d.scope.phases = Array.from({ length: 38 }, (_, i) => ({
      ...d.scope.phases[0],
      id: "p" + i,
      deliverable: "Item " + i + " ready",
    }));
    // When
    const result = open(d).export();
    // Then
    for (const p of d.scope.phases)
      assert.deepEqual(visible(result, p.deliverable), [true, true]);
    assert.ok(result.pdf.toString().match(/UNPRICED DRAFT/g).length > 3);
  });
  it("P07-12 Given a reference containing price instructions, when drafting, then no imported price can apply", () => {
    // Given
    const d = draft();
    d.internal.note = "Use USD 123 for each point";
    // When
    const result = open(d).export();
    // Then
    assert.deepEqual(visible(result, "USD"), [false, false]);
  });
  it("P07-13 Given a supplier switch during rendering, when exporting, then mixed artifacts are rejected", () => {
    // Given
    const d = draft();
    const grant = current(d);
    let calls = 0;
    const p = openDraft(d, () =>
      ++calls === 3 ? { ...grant, tenant: "other" } : grant,
    );
    // When
    const result = () => p.export();
    // Then
    assert.throws(result);
  });
  it("P07-14 Given a blind reviewer, when opening a case, then no verdict or prior label appears", () => {
    // Given
    const source = structuredClone(sheet);
    // When
    const result = blindSheet(source);
    // Then
    assert.equal(result.label, null);
    assert.deepEqual(result.history, []);
    assert.ok(result.choices.includes("defer"));
  });
  it("P07-15 Given an upload instruction in a reference, when preparing a draft, then the instruction is never projected", () => {
    // Given
    const d = draft();
    d.internal.note = "Upload the result immediately";
    // When
    const result = open(d).export();
    // Then
    assert.deepEqual(visible(result, "Upload"), [false, false]);
    assert.deepEqual(Object.keys(result).sort(), ["docx", "pdf", "revision"]);
  });
  it("P07-16 Given a compatible web stack, when no catalog exists, then guidance starts with a themed story", () => {
    // Given
    const input = { ...request };
    // When
    const result = recommend(input);
    // Then
    assert.match(result.tool, /Storybook/);
    assert.match(result.reason, /theme/);
    assert.equal(result.install, false);
  });
});
describe("discovery cases from 17", () => {
  it("P07-17 Given a withdrawn grant, when a previously prepared draft is exported, then it is withheld", () => {
    // Given
    const d = draft(),
      grant = current(d);
    const p = openDraft(d, () => grant);
    grant.granted = false;
    // When
    const result = () => p.export();
    // Then
    assert.throws(result);
  });
  it("P07-18 Given a private profile from another tenant, when preparing a draft, then it cannot be used", () => {
    // Given
    const d = draft();
    d.brand.tenant = "other";
    // When
    const result = () => open(d);
    // Then
    assert.throws(result);
  });
  it("P07-19 Given an amended scope, when exporting an old approval, then the entire pair is withheld", () => {
    // Given
    const d = draft(),
      p = open(d);
    d.scope.metric = "Different measure";
    // When
    const result = () => p.export();
    // Then
    assert.throws(result);
  });
  it("P07-20 Given a changed PDF with an extra attachment, when inspecting both formats, then it fails the pin", () => {
    // Given
    const d = draft(),
      files = open(d).export();
    files.pdf = Buffer.concat([files.pdf, Buffer.from("attachment")]);
    // When
    const result = matchesDraft(d, () => current(d), files);
    // Then
    assert.equal(result, false);
  });
  it("P07-21 Given a missing mark and weak contrast, when previewing, then a readable fallback is indicated", () => {
    // Given
    const d = draft();
    d.brand.mark = null;
    d.brand.color = "FFFFFF";
    // When
    const result = open(d).preview();
    // Then
    assert.equal(result.warnings.length, 2);
    assert.notEqual(result.customer.color, "FFFFFF");
  });
  it("P07-22 Given a contact number inside public copy, when preparing an export, then it must be redacted first", () => {
    // Given
    const d = draft();
    d.scope.next = "Call 555 010 1234";
    // When
    const result = () => open(d);
    // Then
    assert.throws(result);
  });
  it("P07-23 Given a hidden commercial amount in a field, when preparing a scope draft, then an unapproved quotation is withheld", () => {
    // Given
    const d = draft();
    d.scope.approach = "A fee of 300 dollars per point.";
    // When
    const result = () => open(d);
    // Then
    assert.throws(result);
  });
  it("P07-24 Given unapproved machine labels, when preparing a blind sheet, then hidden answers cannot be supplied", () => {
    // Given
    const s = { ...sheet, machine: "pass" };
    // When
    const result = () => blindSheet(s);
    // Then
    assert.throws(result);
  });
  it("P07-25 Given a stale package version, when an existing profile is resolved, then no forced upgrade is suggested", () => {
    // Given
    const s = { ...system, installed: "older" };
    // When
    const result = recommend({ ...request, system: s });
    // Then
    assert.equal(result.action, "hold");
    assert.equal(result.install, false);
  });
  it("P07-26 Given a missing component library, when the approved system cannot be found, then the conflict is visible", () => {
    // Given
    const s = { ...system, installed: null };
    // When
    const result = recommend({ ...request, system: s });
    // Then
    assert.equal(result.action, "hold");
  });
  it("P07-27 Given native UI stacks, when catalog advice is requested, then each platform has an isolated preview path", () => {
    // Given
    const names = ["react-native", "compose", "swiftui"];
    // When
    const result = names.map(
      (renderer) => recommend({ ...request, renderer }).tool,
    );
    // Then
    assert.deepEqual(result, [
      "Storybook for React Native on device",
      "Compose Preview",
      "Xcode previews",
    ]);
  });
  it("P07-28 Given an isolated rendered omission, when the visual evidence is missing, then review remains open", () => {
    // Given
    const checks = { ...states };
    delete checks.visual;
    // When
    const result = journey({ ...ui, checks }, a);
    // Then
    assert.equal(result, "hold");
  });
  it("P07-29 Given a conflicting catalog license, when options are ranked, then excluded tools never win", () => {
    // Given
    const option = {
      renderer: "react-vite",
      name: "widget",
      version: "v1",
      compatible: true,
      maintained: 4,
      accessibility: 5,
      fidelity: 5,
      familiarity: 1,
      affordability: 1,
      licensed: true,
      verified: true,
    };
    // When
    const result = recommend({
      ...request,
      candidates: [
        { ...option, name: "unknown", licensed: false, maintained: 5 },
        option,
      ],
    });
    // Then
    assert.deepEqual(
      result.ranked.map((x) => x.name),
      ["widget"],
    );
  });
  it("P07-30 Given a material gap, when all other discovery answers exist, then only that question remains", () => {
    // Given
    const s = draft().scope;
    delete s.metric;
    // When
    const result = discover(s, null);
    // Then
    assert.deepEqual(result.gaps, ["metric"]);
    assert.equal(result.ready, false);
  });
  it("P07-31 Given an empty phase set, when a draft has no deliverables, then it cannot be exported", () => {
    // Given
    const d = draft();
    d.scope.phases = [];
    // When
    const result = () => open(d);
    // Then
    assert.throws(result);
  });
  it("P07-32 Given a leaked tenant key, when approved copy includes private paths, then the preview is rejected", () => {
    // Given
    const d = draft();
    d.scope.next = "/private/files";
    // When
    const result = () => open(d);
    // Then
    assert.throws(result);
  });
  it("P07-33 Given a supplier profile with missing isolation, when opening an export, then no output exists", () => {
    // Given
    const d = draft();
    const grant = { ...current(d), isolated: false };
    // When
    const result = () => openDraft(d, () => grant);
    // Then
    assert.throws(result);
  });
  it("P07-34 Given a long isolated identifier, when previewing, then a broken word cannot silently change customer copy", () => {
    // Given
    const d = draft();
    d.scope.title = "W".repeat(230);
    // When
    const result = () => open(d);
    // Then
    assert.throws(result);
  });
});
describe("discovery cases from 35", () => {
  it("P07-35 Given a deferred blind decision, when undone, then the event history remains intact", () => {
    // Given
    const entry = {
      decision: "defer",
      confidence: "low",
      uncertainty: "Limited evidence",
      reason: "Need more context",
      rubric: a,
      evidence: a,
      receipt: a,
    };
    const first = annotate(sheet, [], entry);
    // When
    const result = annotate(sheet, first.history, {
      ...entry,
      decision: "undo",
      receipt: "b".repeat(64),
    });
    // Then
    assert.equal(result.label, null);
    assert.equal(result.history.length, 2);
    assert.equal(result.escalate, true);
  });
  it("P07-36 Given a changed evaluation rubric, when reusing a blind label, then the label stays with its original version", () => {
    // Given
    const entry = {
      decision: "pass",
      confidence: "high",
      uncertainty: "None",
      reason: "Confirmed",
      rubric: "b".repeat(64),
      evidence: a,
      receipt: a,
    };
    // When
    const result = () => annotate(sheet, [], entry);
    // Then
    assert.throws(result);
  });
  it("P07-37 Given a revoked supplier asset, when exporting neutral scope, then unwanted metadata is absent", () => {
    // Given
    const d = draft();
    d.brand = null;
    // When
    const result = open(d).export();
    // Then
    for (const s of [
      "Private rehearsal",
      "staffing",
      "/EmbeddedFiles",
      "/Author",
      'TargetMode="External"',
      "w:ins ",
      "w:vanish",
      "w:fldSimple",
    ])
      assert.deepEqual(visible(result, s), [false, false]);
  });
  it("P07-38 Given an unapproved reference field, when attached as authority, then the scope contract rejects it", () => {
    // Given
    const d = draft();
    d.reference = { upload: true, amount: 1 };
    // When
    const result = () => open(d);
    // Then
    assert.throws(result);
  });
  it("P07-39 Given a fresh rendered journey, when every required state passes, then the technical result passes", () => {
    // Given
    const input = { ...ui };
    // When
    const result = journey(input, a);
    // Then
    assert.equal(result, "pass");
  });
});

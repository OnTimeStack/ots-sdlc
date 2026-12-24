// The host provides a disposable, network-denied browser page.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const fixture = readFileSync(
  new URL("../examples/journey.html", import.meta.url),
  "utf8",
);
export async function exercise(page, width) {
  await page.setViewportSize({ width, height: 760 });
  await page.setContent(fixture);
  const select = page.getByRole("combobox", { name: "Preferred time" }),
    button = page.getByRole("button", { name: "Check availability" }),
    status = page.getByRole("status");
  await page.keyboard.press("Tab");
  assert.ok(await select.evaluate((x) => x === document.activeElement));
  assert.equal(await status.getAttribute("aria-live"), "polite");
  const frames = [];
  for (const [index, expected] of [
    "Room A is available.",
    "No rooms available. Try another time.",
    "Lookup failed. Please try again.",
    "Offline. Ask the library desk for availability.",
  ].entries()) {
    if (index) {
      await page.keyboard.press("Shift+Tab");
      assert.ok(await select.evaluate((x) => x === document.activeElement));
      await select.selectOption({ index });
    }
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    assert.equal(await status.textContent(), "Checking availability…");
    await page.getByText(expected, { exact: true }).waitFor({ timeout: 3000 });
    assert.ok(await button.evaluate((x) => x === document.activeElement));
    assert.ok((await button.boundingBox()).height >= 44);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    frames.push(
      createHash("sha256")
        .update(await page.screenshot({ animations: "disabled" }))
        .digest("hex"),
    );
  }
  return {
    width,
    frames,
    keyboard: true,
    liveRegion: true,
    overflow: false,
    touchTarget: true,
    screenReader: null,
    human: null,
  };
}

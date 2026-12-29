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
    for (const control of [select, button]) {
      assert.ok(
        await control.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return (
            rect.width >= 48 &&
            rect.height >= 48 &&
            rect.left >= 0 &&
            rect.right <= innerWidth &&
            element.scrollWidth <= element.clientWidth &&
            [rect.left + 5, rect.right - 5, rect.left + rect.width / 2].every(
              (x) =>
                [
                  rect.top + 5,
                  rect.bottom - 5,
                  rect.top + rect.height / 2,
                ].every((y) =>
                  element.contains(document.elementFromPoint(x, y)),
                ),
            )
          );
        }),
      );
    }
    assert.ok(
      await button.evaluate(
        (element) => getComputedStyle(element).outlineStyle !== "none",
      ),
    );
    const first = await select.boundingBox(),
      second = await button.boundingBox();
    assert.ok(
      Math.max(
        second.y - first.y - first.height,
        second.x - first.x - first.width,
      ) >= 8,
    );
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
  // Change only the available pane, keeping the same viewport and active task.
  const panel = page.locator("main");
  // Start another task with a pointer and finish it with the keyboard.
  await select.selectOption("open");
  await button.click();
  await page.getByText("Room A is available.", { exact: true }).waitFor();
  await page.keyboard.press("Shift+Tab");
  assert.ok(await select.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Tab");
  const prior = await select.inputValue();
  const message = await status.textContent();
  if (width >= 768) {
    for (const size of [440, 439, 441]) {
      await panel.evaluate((el, inlineSize) => {
        el.style.boxSizing = "content-box";
        el.style.width = inlineSize + "px";
      }, size);
      const a = await select.boundingBox(),
        b = await button.boundingBox();
      assert.ok(
        size < 440 ? b.y >= a.y + a.height + 8 : b.x >= a.x + a.width + 8,
      );
      assert.equal(await select.inputValue(), prior);
      assert.equal(await status.textContent(), message);
      assert.ok(await button.evaluate((el) => el === document.activeElement));
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
    }
    await panel.evaluate((el) => el.removeAttribute("style"));
    assert.equal(await select.inputValue(), prior);
    assert.equal(await status.textContent(), message);
    assert.ok(await button.evaluate((el) => el === document.activeElement));
  }
  await page.keyboard.press("Enter");
  await page.getByText("Room A is available.", { exact: true }).waitFor();
  assert.ok(await button.evaluate((el) => el === document.activeElement));
  return {
    inputSwitch: true,
    adaptivePane: width >= 768 ? true : null,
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

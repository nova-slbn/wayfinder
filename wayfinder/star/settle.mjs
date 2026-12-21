// The iframe moves with the paper. Wait for its final hit area, including
// turns between two open points where the drive stays at one.
export async function settleStar(page) {
  await page.waitForTimeout(450);
  await page.waitForFunction(() => {
    const open = document.querySelector('[data-testid^="star-point-"][aria-expanded=true]');
    const phase = document.querySelector("canvas[data-phase]")?.dataset.phase;
    return phase === (open ? "1" : "0") && !document.querySelector("canvas[data-figure]");
  });
}

// Font Awesome draws some icons taller than the font size, which is the height
// of the icon box in the menu.
import { expect, test } from '@playwright/test';

test('Project menu shows its icons whole', async ({ page }) => {
  await page.goto('/download/');
  await page.locator('#nav-dropdown-project').click();
  const icons = page.locator('.dropdown-menu.show .nav-icon');
  await expect(icons.first()).toBeVisible();
  const cutIcons = await icons.evaluateAll(async (elements) => {
    const context = document.createElement('canvas').getContext('2d')!;
    const cut: string[] = [];
    for (const element of elements) {
      const { font, content } = getComputedStyle(element, '::before');
      const glyph = content.replaceAll('"', '');
      await document.fonts.load(font, glyph);
      context.font = font;
      const { actualBoundingBoxAscent, actualBoundingBoxDescent } =
        context.measureText(glyph);
      const height = actualBoundingBoxAscent + actualBoundingBoxDescent;
      // The tolerance is below half a pixel, the height by which the graduation
      // cap exceeds the box.
      if (
        getComputedStyle(element).overflow !== 'visible' &&
        height > element.clientHeight + 0.25
      )
        cut.push(element.className);
    }
    return cut;
  });
  expect(cutIcons).toEqual([]);
});

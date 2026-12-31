import { expect, test } from '@playwright/test';
import { latestV2 } from './site-params';

for (const { device, width, page: docsPage } of [
  { device: 'phone', width: 360, page: 'faq' },
  { device: 'tablet', width: 800, page: 'deployment/custom-distribution' },
]) {
  test(`Version button stays beside the breadcrumb on a ${device}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/docs/${latestV2()}/${docsPage}/`);
    const firstItem = page.locator('.td-breadcrumbs__item').first();
    const versionButton = page.getByTitle('This is the current version');
    await expect(versionButton).toBeVisible();
    const itemBox = (await firstItem.boundingBox())!;
    const buttonBox = (await versionButton.boundingBox())!;
    expect(buttonBox.y).toBeLessThan(itemBox.y + itemBox.height);
    expect(buttonBox.y + buttonBox.height).toBeGreaterThan(itemBox.y);
  });
}

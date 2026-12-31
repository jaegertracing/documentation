// Compares each page that the baseline lists with its baseline images. The
// projects in playwright.visual.config.ts set the color mode and the width.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const paths: string[] = JSON.parse(
  readFileSync('tmp/visual-baseline/pages.json', 'utf8'),
);

// One image of a whole very tall page is unreliable: parts of it can be white,
// and two images of the same page can differ.
const MAX_IMAGE_HEIGHT = 16_000;

// The image is filled, so that a filter, an opacity, or a border that a style
// adds to images changes how it looks. The corner of another color shows how
// the image is cropped.
const PLACEHOLDER_IMAGE = `
  <svg xmlns="http://www.w3.org/2000/svg" width="400" height="200">
    <rect width="400" height="200" fill="orange"/>
    <rect width="200" height="100" fill="steelblue"/>
  </svg>`;

for (const path of paths) {
  test(path, async ({ page, baseURL }) => {
    await page.route(
      (url) => url.origin !== baseURL,
      async (route) => {
        const type = route.request().resourceType();
        if (type === 'image') {
          return route.fulfill({
            contentType: 'image/svg+xml',
            body: PLACEHOLDER_IMAGE,
          });
        }
        // Other requests, such as analytics hits, must not reach their host.
        if (!['script', 'stylesheet', 'font'].includes(type)) {
          return route.abort();
        }
        const response = await route.fetch();
        expect(response).toBeOK();
        return route.fulfill({ response });
      },
    );

    const response = await page.goto(path);
    expect(response?.status(), `${path} must exist in this build`).toBe(200);
    await expect(page.locator('.mermaid:not(:has(svg))')).toHaveCount(0);
    // The last-modified line names the date and the commit of the last content
    // change. Only the text is replaced, so that the style of the link is
    // compared.
    await page
      .locator('.td-page-meta__lastmod')
      .evaluateAll((lastModifiedLines) => {
        for (const lastModifiedLine of lastModifiedLines) {
          const textWalker = document.createTreeWalker(
            lastModifiedLine,
            NodeFilter.SHOW_TEXT,
          );
          while (textWalker.nextNode()) {
            const text = textWalker.currentNode as Text;
            text.data = text.parentElement!.closest('a')
              ? 'Subject of the commit (0000000)'
              : text.data.replace(/\w+ \d+, \d{4}/, 'January 1, 2000');
          }
        }
      });

    const { scrollWidth, scrollHeight } = await page.evaluate(() => {
      const { scrollWidth, scrollHeight } = document.documentElement;
      return { scrollWidth, scrollHeight };
    });
    const width = page.viewportSize()!.width;
    const directory = path.split('/').filter(Boolean);
    // The checks are soft so that a page of a different size still gets its
    // images into the report. The images stop at the width of the window, so
    // only the size shows that a page scrolls sideways.
    expect
      .soft(`${scrollWidth} x ${scrollHeight} px\n`, 'page size')
      .toMatchSnapshot([...directory, 'size.txt']);
    for (let top = 0; top < scrollHeight; top += MAX_IMAGE_HEIGHT) {
      await expect
        .soft(page)
        .toHaveScreenshot([...directory, `from-${top}px.png`], {
          fullPage: true,
          clip: {
            x: 0,
            y: top,
            width,
            height: Math.min(MAX_IMAGE_HEIGHT, scrollHeight - top),
          },
        });
    }
  });
}

// Compares images of the pages in public/ with a baseline taken from another
// build. `npm run test:visual:record` takes the baseline and
// `npm run test:visual:compare` compares with it. The baseline, the results, and
// the report are under tmp/, which git ignores, so the baseline survives a
// branch switch.
import { defineConfig } from '@playwright/test';

const maxDiffPixels = Number(process.env.MAX_DIFF_PIXELS ?? 0);

export default defineConfig({
  testDir: 'tests/visual',
  testMatch: 'compare-pages.ts',
  outputDir: 'tmp/visual-results',
  snapshotPathTemplate: 'tmp/visual-baseline/{projectName}/{arg}{ext}',
  // Playwright would otherwise record a missing image instead of reporting it.
  updateSnapshots: 'none',
  fullyParallel: true,
  timeout: 120_000,
  expect: {
    timeout: 30_000,
    toHaveScreenshot: {
      // Chromium can draw an edge pixel one color level differently from run to
      // run, and this threshold ignores a difference of one level. Playwright
      // also ignores pixels that it takes for smoothed edges of text and shapes.
      threshold: 0.005,
      maxDiffPixels,
    },
  },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'tmp/visual-report', open: 'never' }],
  ],
  use: { baseURL: 'http://localhost:1414' },
  projects: (['light', 'dark'] as const).flatMap((colorScheme) =>
    [1280, 900, 390].map((width) => ({
      name: `${colorScheme}-${width}`,
      use: { colorScheme, viewport: { width, height: 900 } },
    })),
  ),
  webServer: {
    command: 'npm run _pagefind -- --serve',
    url: 'http://localhost:1414/',
    // A server that is already running may serve another checkout.
    reuseExistingServer: false,
  },
});

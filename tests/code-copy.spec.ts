// In a console block, the copy button leaves out what the highlighter takes for
// command output, and the highlighter takes the body of a heredoc for output.
// The signing key on the download page is such a body, and readers have to copy
// it whole.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

function keyImportCommand(): string {
  const match =
    /gpg --import <<EOF\n-----BEGIN PGP PUBLIC KEY BLOCK-----\n[^`]*\n-----END PGP PUBLIC KEY BLOCK-----\nEOF\n/.exec(
      readFileSync('content/download.md', 'utf8'),
    );
  if (!match) throw new Error('content/download.md has no key import command');
  return match[0];
}

test('copy button on /download/ copies the whole key import command', async ({
  page,
}) => {
  // The stub keeps the test away from the clipboard of the machine it runs on.
  await page.addInitScript(() => {
    navigator.clipboard.writeText = async (text) => {
      document.documentElement.dataset.copiedText = text;
    };
  });
  await page.goto('/download/');
  const block = page.locator('.highlight', { hasText: 'gpg --import' });
  await block.hover();
  await block.getByRole('button').click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-copied-text',
    keyImportCommand(),
  );
});

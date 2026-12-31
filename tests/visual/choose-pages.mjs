// Starts a new visual baseline: empties the baseline directory given as the
// argument and writes pages.json there, the list of pages to photograph. The
// pages are chosen from the build in public/ so that together they contain
// every HTML tag and every CSS class that the site uses.
import {
  globSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';

const HIDDEN_TEXT = /<!--.*?-->|(?<=<(script|style)\b[^>]*>).*?(?=<\/\1>)/gs;
const START_TAG = /<([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
const CLASS_VALUE = /\sclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/i;

/**
 * The features of a page. A feature is an HTML tag or a CSS class that `html`
 * uses, written as `<a` or `.a`.
 */
function tagsAndClasses(html) {
  const foundFeatures = new Set();
  const markup = html.replace(HIDDEN_TEXT, '');
  for (const [, tag, attributes] of markup.matchAll(START_TAG)) {
    foundFeatures.add(`<${tag}`);
    const value = CLASS_VALUE.exec(attributes)?.slice(1).join('') ?? '';
    for (const name of value.match(/\S+/g) ?? []) foundFeatures.add(`.${name}`);
  }
  return foundFeatures;
}

const baselineDir = process.argv[2];
// The order decides ties between pages, so the same build gives the same list.
const files = globSync('public/**/*.html').sort();
const pages = files.map((file) => ({
  path: file.replace(/^public/, '').replace(/index\.html$/, ''),
  features: tagsAndClasses(readFileSync(file, 'utf8')),
}));

const uncoveredFeatures = new Set(
  pages.flatMap(({ features }) => [...features]),
);
const featureCount = uncoveredFeatures.size;
const chosenPaths = [];
while (uncoveredFeatures.size > 0) {
  const uncoveredCount = ({ features }) =>
    features.intersection(uncoveredFeatures).size;
  const bestPage = pages.reduce((a, b) =>
    uncoveredCount(b) > uncoveredCount(a) ? b : a,
  );
  chosenPaths.push(bestPage.path);
  for (const feature of bestPage.features) uncoveredFeatures.delete(feature);
}

rmSync(baselineDir, { recursive: true, force: true });
mkdirSync(baselineDir, { recursive: true });
writeFileSync(
  `${baselineDir}/pages.json`,
  JSON.stringify(chosenPaths, null, 2),
);
console.log(
  `${chosenPaths.length} of ${pages.length} pages hold all ${featureCount} tags and classes`,
);

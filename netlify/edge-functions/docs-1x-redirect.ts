import type { Context } from 'https://edge.netlify.com';

const V1_LAST = '1.76';

// Pages of earlier 1.x versions, and their aliases, that V1_LAST doesn't have,
// with the page each one redirects to. /sdk-migration/ replaced the client
// library pages. Their V1_LAST URLs redirect too, because browsers cached the
// redirects that used to point there. The 1.x docs are frozen, so this list
// shouldn't grow.
const MISSING_FROM_V1_LAST = new Map([
  ['client-features', '/sdk-migration/'],
  ['client-libraries', '/sdk-migration/'],
  ['client-libraries/client-features', '/sdk-migration/'],
  ['deployment/opentelemetry', `/docs/${V1_LAST}/`],
  ['opentelemetry', `/docs/${V1_LAST}/`],
]);

export default async function handler(
  request: Request,
  context: Context,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  const match = path.match(/^\/docs\/1\.\d+(\/.*)?$/);
  if (!match) {
    return context.next();
  }
  const splat = match[1] ?? '';
  const page = splat.replace(/^\/|\/$/g, '');
  const newPath = MISSING_FROM_V1_LAST.get(page) ?? `/docs/${V1_LAST}${splat}`;
  if (newPath === path) {
    return context.next();
  }
  const newUrl = new URL(newPath, url.origin);
  newUrl.search = url.search;

  return Response.redirect(newUrl.toString(), 301);
}

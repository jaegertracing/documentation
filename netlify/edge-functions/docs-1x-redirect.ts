import type { Context } from 'https://edge.netlify.com';

const V1_LAST = '1.76';

// Pages of earlier 1.x versions, and their aliases, that V1_LAST doesn't have.
// They redirect to its landing page, from their V1_LAST URLs too, because
// browsers cached the redirects that used to point there. The 1.x docs are
// frozen, so this list shouldn't grow.
const MISSING_FROM_V1_LAST = new Set([
  'client-features',
  'client-libraries',
  'client-libraries/client-features',
  'deployment/opentelemetry',
  'opentelemetry',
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
  const isMissing = MISSING_FROM_V1_LAST.has(splat.replace(/^\/|\/$/g, ''));
  const newPath = `/docs/${V1_LAST}${isMissing ? '/' : splat}`;
  if (newPath === path) {
    return context.next();
  }
  const newUrl = new URL(newPath, url.origin);
  newUrl.search = url.search;

  return Response.redirect(newUrl.toString(), 301);
}

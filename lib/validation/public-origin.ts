import "server-only";
import { timingSafeEqual } from "node:crypto";

const pagesHost = /^(?:[a-z0-9-]+\.)?deutscher-kater\.pages\.dev$/;
function sameSecret(actual: string | null, expected: string | undefined) {
  if (!actual || !expected || expected.length < 32) return false;
  const a = Buffer.from(actual),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
/** Only the authenticated Pages gateway may supply a different public origin. */
export function publicRequestOrigin(request: Request) {
  const url = new URL(request.url);
  let direct = url.origin;
  try {
    const host = request.headers.get("host");
    if (host) {
      const candidate = new URL(url.protocol + "//" + host);
      if (
        !candidate.username &&
        !candidate.password &&
        candidate.pathname === "/" &&
        !candidate.search &&
        !candidate.hash
      )
        direct = candidate.origin;
    }
  } catch {
    /* Keep the actual request URL when Host cannot be parsed. */
  }
  const claimed = request.headers.get("x-dk-public-origin");
  if (
    !claimed ||
    !sameSecret(
      request.headers.get("x-dk-proxy-token"),
      process.env.DK_PROXY_SHARED_SECRET,
    )
  )
    return direct;
  try {
    const forwarded = new URL(claimed);
    if (
      forwarded.protocol === "https:" &&
      !forwarded.port &&
      pagesHost.test(forwarded.hostname) &&
      claimed === forwarded.origin
    )
      return forwarded.origin;
  } catch {
    /* An unrecognized proxy origin never becomes a redirect or CSRF authority. */
  }
  return direct;
}

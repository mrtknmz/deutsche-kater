const validPage =
  /^(?:\/|\/(?:today|curriculum|practice|tutor|errors|notes|words|wortliste|study|search|compare|offline|progress|settings|premium)|\/learn\/R19-T-\d{3}|\/masterbook\/r19-c\d{2}|\/errors\/[1-9]\d{0,15})$/u;
const internalOrigin = "https://deutscher-kater.invalid";

/** Return only an app page; exclude actions, auth routes and cross-origin URLs. */
export function studyReturnPath(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > 1800 ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\s\p{Cc}]/u.test(value)
  )
    return null;
  try {
    const parsed = new URL(value, internalOrigin);
    const rawPath = value.split(/[?#]/, 1)[0];
    if (
      parsed.origin !== internalOrigin ||
      rawPath !== parsed.pathname ||
      !validPage.test(parsed.pathname)
    )
      return null;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return null;
  }
}

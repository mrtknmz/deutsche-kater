import { readFileSync } from "node:fs";
import type { BrowserContext } from "@playwright/test";
import { previewSession } from "../../tools/masterbook/r19-hosted-session.mjs";

const previewProject = "ivhuyfuzatwaptukcuck";
const appProject = "prj_yk9ejseslsbus7QMwuLTxJIZ0lIJ";
let cached: { base: string; deployment: string } | undefined;

export function previewTarget() {
  if (cached) return cached;
  const receipt = process.env.R19_E2E_DEPLOYMENT_RECEIPT;
  if (!receipt)
    throw new Error(
      "R19_E2E_DEPLOYMENT_RECEIPT must point to a Ready Preview deployment receipt.",
    );
  const d = JSON.parse(readFileSync(receipt, "utf8")).deployment;
  if (
    d?.inspectorUrl !==
      "https://vercel.com/mert-ks-projects/deutscher-kater/" +
        d?.id?.slice(4) ||
    (d.projectId !== undefined && d.projectId !== appProject) ||
    d.target !== null ||
    d.readyState !== "READY" ||
    !/^dpl_[a-zA-Z0-9]+$/u.test(d.id) ||
    !/^https:\/\/deutscher-kater-[a-z0-9]+-mert-ks-projects\.vercel\.app$/u.test(
      d.url,
    )
  )
    throw new Error(
      "The browser suite accepts only a Ready Preview of the Deutscher Kater project.",
    );
  cached = { base: d.url, deployment: d.id };
  return cached;
}

let environment: Promise<void> | undefined;
async function verifyEnvironment() {
  environment ??= (async () => {
    const first = await fetch(previewTarget().base + "/login", {
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    const policy = first.headers.get("content-security-policy") ?? "";
    if (
      first.status !== 200 ||
      !policy.includes(previewProject + ".supabase.co")
    )
      throw new Error(
        "The deployed site did not identify its isolated Preview database.",
      );
  })();
  return environment;
}

export async function signInWithSession(context: BrowserContext) {
  await verifyEnvironment();
  const session = await previewSession("preview");
  try {
    await context.addCookies(
      session.cookies().map(({ name, value }) => ({
        name,
        value,
        url: previewTarget().base + "/",
        sameSite: "Lax" as const,
        secure: true,
        httpOnly: true,
      })),
    );
  } catch (error) {
    await session.signOut();
    throw error;
  }
  return session;
}

export async function signIn(context: BrowserContext) {
  return (await signInWithSession(context)).signOut;
}

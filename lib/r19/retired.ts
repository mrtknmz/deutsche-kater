import "server-only";
import { getMember } from "@/lib/auth/member";
import { apiFailure, apiJson, verifyOrigin } from "@/lib/validation/http";
import { requirePremium } from "@/lib/billing/access";
async function retired(premium = false) {
  const member = await getMember();
  if (premium) await requirePremium(member);
  return apiJson(
    {
      code: "ACTIVITY_RETIRED",
      error:
        "Bu eski çalışma yolu artık kullanılmıyor. Derslerden veya alıştırmalardan devam edebilirsin.",
    },
    410,
  );
}
export function retiredPremiumPost(request: Request) {
  return handlePost(request, true);
}
export function retiredPost(request: Request) {
  return handlePost(request, false);
}
async function handlePost(request: Request, premium: boolean) {
  try {
    verifyOrigin(request);
    return await retired(premium);
  } catch (error) {
    return apiFailure(error);
  }
}
export async function retiredGet() {
  try {
    return await retired();
  } catch (error) {
    return apiFailure(error);
  }
}

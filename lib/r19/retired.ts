import "server-only";
import { getMember } from "@/lib/auth/member";
import { apiFailure, apiJson, verifyOrigin } from "@/lib/validation/http";
async function retired() {
  await getMember();
  return apiJson(
    {
      code: "ACTIVITY_RETIRED",
      error:
        "Bu eski çalışma yolu artık kullanılmıyor. Derslerden veya alıştırmalardan devam edebilirsin.",
    },
    410,
  );
}
export async function retiredPost(request: Request) {
  try {
    verifyOrigin(request);
    return await retired();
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

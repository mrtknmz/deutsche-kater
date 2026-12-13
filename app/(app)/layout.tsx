import { requirePageMember } from "@/lib/auth/member";
import { studyScopeForUser } from "@/lib/r19/local-scope";
import { Shell } from "@/components/shell";

const accountNames = { mert: "Mert", kardelen: "Kardelen", preview: "Preview" };

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { userId, handle } = await requirePageMember();
  return (
    <Shell scope={studyScopeForUser(userId)} accountName={accountNames[handle]}>
      {children}
    </Shell>
  );
}

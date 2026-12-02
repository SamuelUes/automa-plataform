import { redirect } from "next/navigation";
import { orgPath } from "@/lib/org-path";

export default async function DelegationsPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  redirect(`${orgPath(orgSlug, "/operations")}?tab=delegations`);
}

import { redirect } from "next/navigation";
import { orgPath } from "@/lib/org-path";

export default async function FollowupsPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  redirect(`${orgPath(orgSlug, "/operations")}?tab=follow-ups`);
}

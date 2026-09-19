import { redirect } from "next/navigation";

export default function FollowUpsPage() {
  redirect("/operations?tab=follow-ups");
}

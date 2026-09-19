import { redirect } from "next/navigation";

export default function ApprovalsPage() {
  redirect("/operations?tab=approvals");
}

import { redirect } from "next/navigation";

export default function DelegationsPage() {
  redirect("/operations?tab=delegations");
}

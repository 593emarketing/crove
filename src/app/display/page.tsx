import { redirect } from "next/navigation";

/** Legacy /display → root */
export default function DisplayPage() {
  redirect("/");
}

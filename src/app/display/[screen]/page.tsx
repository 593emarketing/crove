import { redirect } from "next/navigation";
import { isScreenId } from "@/lib/screens";
import { notFound } from "next/navigation";

/** Legacy /display/1|/display/2 → root (port already selects screen) */
export default async function DisplayScreenPage({
  params,
}: {
  params: Promise<{ screen: string }>;
}) {
  const { screen } = await params;
  if (!isScreenId(screen)) notFound();
  redirect("/");
}

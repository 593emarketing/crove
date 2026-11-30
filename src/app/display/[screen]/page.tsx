import DisplayPlayer from "@/components/DisplayPlayer";
import { isScreenId } from "@/lib/screens";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return [{ screen: "1" }, { screen: "2" }];
}

export default async function DisplayScreenPage({
  params,
}: {
  params: Promise<{ screen: string }>;
}) {
  const { screen } = await params;
  if (!isScreenId(screen)) notFound();
  return <DisplayPlayer screenId={screen} />;
}

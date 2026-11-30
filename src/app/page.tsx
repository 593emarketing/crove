import DisplayPlayer from "@/components/DisplayPlayer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Crove",
  robots: { index: false, follow: false },
};

/** Root URL is the TV screen — port 3010 → TV1, 3011 → TV2 */
export default function HomePage() {
  return <DisplayPlayer />;
}

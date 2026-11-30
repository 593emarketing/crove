import DisplayPlayer from "@/components/DisplayPlayer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Crove Ekran",
  description: "Dikey TV menü ekranı",
  robots: { index: false, follow: false },
};

export default function DisplayPage() {
  // Screen is resolved in the browser from host port (3010/3011).
  return <DisplayPlayer />;
}

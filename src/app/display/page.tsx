import DisplayPlayer from "@/components/DisplayPlayer";
import { defaultScreenId } from "@/lib/screens";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Crove Ekran",
  description: "Dikey TV menü ekranı",
};

export default function DisplayPage() {
  const screenId = defaultScreenId();
  return <DisplayPlayer screenId={screenId} />;
}

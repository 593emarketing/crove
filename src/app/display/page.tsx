"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import DisplayPlayer from "@/components/DisplayPlayer";
import { screenIdFromPort } from "@/lib/screens";

/**
 * Prefer explicit /display/1 or /display/2.
 * This page redirects by host port when possible; until then plays via port detection.
 */
export default function DisplayPage() {
  const router = useRouter();

  useEffect(() => {
    const fromPort = screenIdFromPort(window.location.port);
    if (fromPort) {
      router.replace(`/display/${fromPort}`);
    }
  }, [router]);

  return <DisplayPlayer />;
}

"use client";

import { useEffect, useState } from "react";
import {
  defaultScreenId,
  resolveScreenId,
  screenIdFromPort,
  type ScreenId,
} from "@/lib/screens";

export function useScreenId(forced?: ScreenId): ScreenId {
  const [screenId, setScreenId] = useState<ScreenId>(forced ?? "1");

  useEffect(() => {
    if (forced) {
      setScreenId(forced);
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("screen");
    const pathMatch = window.location.pathname.match(/\/display\/([12])\/?$/);
    const fromPath = pathMatch?.[1] ?? null;
    const fromPort = screenIdFromPort(window.location.port);

    setScreenId(
      resolveScreenId(fromQuery, resolveScreenId(fromPath, fromPort ?? defaultScreenId())),
    );
  }, [forced]);

  return screenId;
}

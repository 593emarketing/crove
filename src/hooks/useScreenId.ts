"use client";

import { useEffect, useState } from "react";
import {
  defaultScreenId,
  resolveScreenId,
  screenIdFromPort,
  type ScreenId,
} from "@/lib/screens";

export function useScreenId(forced?: ScreenId): ScreenId {
  const [screenId, setScreenId] = useState<ScreenId>(forced ?? defaultScreenId());

  useEffect(() => {
    if (forced) {
      setScreenId(forced);
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("screen");
    const fromPort = screenIdFromPort(window.location.port);
    setScreenId(resolveScreenId(fromQuery, fromPort ?? defaultScreenId()));
  }, [forced]);

  return screenId;
}

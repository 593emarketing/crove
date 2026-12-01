"use client";

import { useEffect, useState } from "react";
import {
  defaultScreenId,
  resolveScreenId,
  screenIdFromPort,
  type ScreenId,
} from "@/lib/screens";

function readBrowserScreenId(forced?: ScreenId): ScreenId {
  if (forced) return forced;
  if (typeof window === "undefined") return defaultScreenId();

  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get("screen");
  const pathMatch = window.location.pathname.match(/\/display\/([12])\/?$/);
  const fromPath = pathMatch?.[1] ?? null;
  const fromPort = screenIdFromPort(window.location.port);

  return resolveScreenId(
    fromQuery,
    resolveScreenId(fromPath, fromPort ?? defaultScreenId()),
  );
}

export function useScreenId(forced?: ScreenId): ScreenId {
  const [screenId, setScreenId] = useState<ScreenId>(() =>
    readBrowserScreenId(forced),
  );

  useEffect(() => {
    setScreenId(readBrowserScreenId(forced));
  }, [forced]);

  return screenId;
}

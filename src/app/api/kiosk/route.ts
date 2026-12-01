import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import {
  bumpReload,
  readKiosk,
  screenReloadToken,
} from "@/lib/kiosk";
import { resolveScreenId, screenIdFromRequest } from "@/lib/screens";

export const dynamic = "force-dynamic";

/** TVs poll this — when token changes they hard-reload. */
export async function GET(request: Request) {
  const screenId = screenIdFromRequest(request);
  const state = await readKiosk();
  return NextResponse.json({
    screenId,
    reloadToken: screenReloadToken(state, screenId),
  });
}

/** Admin: force remote refresh on one or both TVs. */
export async function POST(request: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  }

  let screen: string | undefined;
  try {
    const body = (await request.json()) as { screen?: string };
    screen = body.screen;
  } catch {
    screen = undefined;
  }

  const target =
    screen === "all" || screen === "1" || screen === "2"
      ? screen
      : resolveScreenId(screen, screenIdFromRequest(request));

  const state = await bumpReload(target === "all" ? "all" : target);
  return NextResponse.json({
    ok: true,
    screen: target,
    reloadToken:
      target === "all"
        ? state.token
        : screenReloadToken(state, target),
  });
}

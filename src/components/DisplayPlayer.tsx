"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useScreenId } from "@/hooks/useScreenId";
import type { ScreenId } from "@/lib/screens";

type DisplayItem = {
  id: string;
  url: string;
  originalName: string;
  mimeType: string;
};

const PLAYLIST_MS = 15_000;
const KIOSK_POLL_MS = 8_000;
const HARD_RELOAD_MS = 4 * 60 * 60_000;
const STUCK_MS = 6_000;

async function playSafe(video: HTMLVideoElement) {
  video.muted = true;
  video.setAttribute("muted", "true");
  try {
    await video.play();
  } catch {
    window.setTimeout(() => {
      void video.play().catch(() => undefined);
    }, 400);
  }
}

async function hardReload() {
  try {
    const res = await fetch(`/api/kiosk?_p=${Date.now()}`, {
      cache: "no-store",
    });
    if (!res.ok) return;
  } catch {
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.set("_r", String(Date.now()));
  window.location.replace(url.toString());
}

/**
 * Kiosk player: cycles playlist items; never calls video.load() on soft recovery
 * (load() freezes many Smart TVs on the first static menu frame).
 */
export default function DisplayPlayer({
  screenId: forcedScreen,
}: {
  screenId?: ScreenId;
}) {
  const screenId = useScreenId(forcedScreen);
  const videoRef = useRef<HTMLVideoElement>(null);
  const boundRef = useRef("");
  const reloadTokenRef = useRef<string | null>(null);
  const lastTickRef = useRef({ time: -1, at: Date.now() });
  const [items, setItems] = useState<DisplayItem[]>([]);
  const [index, setIndex] = useState(0);

  const loadPlaylist = useCallback(async () => {
    try {
      const res = await fetch(`/api/playlist?screen=${screenId}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { items: DisplayItem[] };
      const next = data.items || [];
      setItems((prev) => {
        const same =
          prev.length === next.length &&
          prev.every(
            (item, i) =>
              item.id === next[i]?.id && item.url === next[i]?.url,
          );
        return same ? prev : next;
      });
      setIndex((i) => (next.length ? Math.min(i, next.length - 1) : 0));
    } catch {
      // keep last
    }
  }, [screenId]);

  const pollKiosk = useCallback(async () => {
    try {
      const res = await fetch(`/api/kiosk?screen=${screenId}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { reloadToken?: string };
      const token = data.reloadToken || "";
      if (reloadTokenRef.current === null) {
        reloadTokenRef.current = token;
        return;
      }
      if (token && token !== reloadTokenRef.current) {
        void hardReload();
      }
    } catch {
      // ignore
    }
  }, [screenId]);

  useEffect(() => {
    void loadPlaylist();
    const id = window.setInterval(() => void loadPlaylist(), PLAYLIST_MS);
    return () => window.clearInterval(id);
  }, [loadPlaylist]);

  useEffect(() => {
    void pollKiosk();
    const id = window.setInterval(() => void pollKiosk(), KIOSK_POLL_MS);
    return () => window.clearInterval(id);
  }, [pollKiosk]);

  useEffect(() => {
    const id = window.setInterval(() => void hardReload(), HARD_RELOAD_MS);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const kick = () => {
      void loadPlaylist();
      void pollKiosk();
      const video = videoRef.current;
      if (video) void playSafe(video);
    };
    window.addEventListener("focus", kick);
    document.addEventListener("visibilitychange", kick);
    window.addEventListener("pageshow", kick);
    return () => {
      window.removeEventListener("focus", kick);
      document.removeEventListener("visibilitychange", kick);
      window.removeEventListener("pageshow", kick);
    };
  }, [loadPlaylist, pollKiosk]);

  const current = items[index];
  const multi = items.length > 1;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !current) return;

    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    // Multi-item: advance on ended. Single: native loop.
    video.loop = !multi;

    if (boundRef.current === current.url) {
      void playSafe(video);
      return;
    }

    boundRef.current = current.url;
    lastTickRef.current = { time: -1, at: Date.now() };
    video.src = current.url;
    // One load on src change only — never on soft recovery.
    video.load();

    const onReady = () => {
      void playSafe(video);
      lastTickRef.current = { time: video.currentTime, at: Date.now() };
    };
    video.addEventListener("loadeddata", onReady, { once: true });
    video.addEventListener("canplay", onReady, { once: true });
    void playSafe(video);

    return () => {
      video.removeEventListener("loadeddata", onReady);
      video.removeEventListener("canplay", onReady);
    };
  }, [current, multi]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let advancing = false;
    const resume = () => void playSafe(video);

    const nextItem = () => {
      if (advancing) return;
      advancing = true;
      if (multi) {
        setIndex((i) => (i + 1) % items.length);
      } else {
        try {
          video.currentTime = 0.05;
        } catch {
          // ignore
        }
        resume();
      }
      window.setTimeout(() => {
        advancing = false;
      }, 800);
    };

    const onEnded = () => nextItem();

    // Some TVs never fire ended — advance once near the end.
    const onTimeUpdate = () => {
      const d = video.duration;
      if (!Number.isFinite(d) || d < 1) return;
      if (d - video.currentTime <= 0.35) nextItem();
    };

    const onPause = () => {
      if (advancing) return;
      window.setTimeout(resume, 80);
    };

    video.addEventListener("ended", onEnded);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("pause", onPause);
    video.addEventListener("stalled", resume);
    video.addEventListener("waiting", resume);

    const tick = window.setInterval(() => {
      if (advancing) return;
      if (video.paused) resume();

      const now = Date.now();
      const ct = video.currentTime;
      const last = lastTickRef.current;

      if (last.time < 0 || Math.abs(ct - last.time) > 0.12) {
        lastTickRef.current = { time: ct, at: now };
        return;
      }

      if (!video.currentSrc) {
        lastTickRef.current = { time: ct, at: now };
        return;
      }

      // Frozen playhead: advance slide or soft restart — never video.load().
      if (now - last.at >= STUCK_MS) {
        nextItem();
        lastTickRef.current = { time: 0, at: now };
      }
    }, 1000);

    return () => {
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("stalled", resume);
      video.removeEventListener("waiting", resume);
      window.clearInterval(tick);
    };
  }, [current, items.length, multi]);

  return (
    <main
      style={{
        position: "fixed",
        inset: 0,
        margin: 0,
        background: "#000",
        overflow: "hidden",
      }}
    >
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        preload="auto"
        controls={false}
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          objectFit: "cover",
          background: "#000",
        }}
      />
    </main>
  );
}

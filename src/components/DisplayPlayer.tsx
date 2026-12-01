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
const HARD_RELOAD_MS = 20 * 60_000; // Smart TVs drift — full reload every 20 min
const STUCK_RELOAD_MS = 12_000;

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

function hardReload() {
  const url = new URL(window.location.href);
  url.searchParams.set("_r", String(Date.now()));
  window.location.replace(url.toString());
}

/** Dead-simple kiosk player for Smart TVs + remote auto-reload. */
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
  const [url, setUrl] = useState("");

  const loadPlaylist = useCallback(async () => {
    try {
      const res = await fetch(`/api/playlist?screen=${screenId}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { items: DisplayItem[] };
      const first = data.items?.[0];
      if (first?.url) setUrl(first.url);
    } catch {
      // keep last url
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
        hardReload();
      }
    } catch {
      // ignore transient errors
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

  // Periodic full page refresh — recovers frozen Smart TV tabs.
  useEffect(() => {
    const id = window.setInterval(() => hardReload(), HARD_RELOAD_MS);
    return () => window.clearInterval(id);
  }, []);

  // TV browsers often pause when the panel sleeps — resume on any wake signal.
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

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !url) return;
    if (boundRef.current === url) {
      void playSafe(video);
      return;
    }
    boundRef.current = url;
    lastTickRef.current = { time: -1, at: Date.now() };
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    video.load();
    const kick = () => {
      void playSafe(video);
      lastTickRef.current = { time: video.currentTime, at: Date.now() };
    };
    video.addEventListener("loadeddata", kick, { once: true });
    video.addEventListener("canplay", kick, { once: true });
    void playSafe(video);
    return () => {
      video.removeEventListener("loadeddata", kick);
      video.removeEventListener("canplay", kick);
    };
  }, [url]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const resume = () => void playSafe(video);
    const onEnded = () => {
      try {
        video.currentTime = 0;
      } catch {
        // ignore
      }
      resume();
    };
    video.addEventListener("pause", resume);
    video.addEventListener("ended", onEnded);
    video.addEventListener("stalled", resume);
    video.addEventListener("waiting", resume);

    const tick = window.setInterval(() => {
      if (video.paused) resume();

      const now = Date.now();
      const ct = video.currentTime;
      const last = lastTickRef.current;
      if (last.time < 0 || Math.abs(ct - last.time) > 0.1) {
        lastTickRef.current = { time: ct, at: now };
        return;
      }
      // Playhead frozen too long → full remote-style page reload.
      if (now - last.at >= STUCK_RELOAD_MS) {
        hardReload();
      }
    }, 2000);

    return () => {
      video.removeEventListener("pause", resume);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("stalled", resume);
      video.removeEventListener("waiting", resume);
      window.clearInterval(tick);
    };
  }, [url]);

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
        loop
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

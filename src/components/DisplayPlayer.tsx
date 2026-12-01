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

/** Dead-simple kiosk player for Smart TVs. */
export default function DisplayPlayer({
  screenId: forcedScreen,
}: {
  screenId?: ScreenId;
}) {
  const screenId = useScreenId(forcedScreen);
  const videoRef = useRef<HTMLVideoElement>(null);
  const boundRef = useRef("");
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

  useEffect(() => {
    void loadPlaylist();
    const id = window.setInterval(() => void loadPlaylist(), 15_000);
    return () => window.clearInterval(id);
  }, [loadPlaylist]);

  // TV browsers often pause when the panel sleeps — resume on any wake signal.
  useEffect(() => {
    const kick = () => {
      void loadPlaylist();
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
  }, [loadPlaylist]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !url) return;
    if (boundRef.current === url) {
      void playSafe(video);
      return;
    }
    boundRef.current = url;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    video.load();
    const kick = () => void playSafe(video);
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

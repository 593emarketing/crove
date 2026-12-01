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
  try {
    await video.play();
  } catch {
    window.setTimeout(() => {
      video.muted = true;
      void video.play().catch(() => undefined);
    }, 500);
  }
}

/**
 * Minimal kiosk player — Smart TVs need simple src + native loop.
 * No blob re-fetch, no hard reload (those cause permanent black screens).
 */
export default function DisplayPlayer({
  screenId: forcedScreen,
}: {
  screenId?: ScreenId;
}) {
  const screenId = useScreenId(forcedScreen);
  const videoRef = useRef<HTMLVideoElement>(null);
  const urlRef = useRef("");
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
      const nextItems = data.items || [];

      setItems((prev) => {
        const same =
          prev.length === nextItems.length &&
          prev.every(
            (item, i) =>
              item.id === nextItems[i]?.id && item.url === nextItems[i]?.url,
          );
        return same ? prev : nextItems;
      });
      setIndex((current) =>
        nextItems.length ? Math.min(current, nextItems.length - 1) : 0,
      );
    } catch {
      // keep last known playlist
    }
  }, [screenId]);

  useEffect(() => {
    void loadPlaylist();
    const timer = window.setInterval(() => void loadPlaylist(), 60_000);
    return () => window.clearInterval(timer);
  }, [loadPlaylist]);

  const current = items[index];
  const multi = items.length > 1;

  // Bind src only when URL changes — never clear to blank.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !current) return;

    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.disablePictureInPicture = true;
    video.setAttribute("playsinline", "true");
    video.setAttribute("webkit-playsinline", "true");
    video.setAttribute("muted", "true");
    // Single clip: native loop. Multi: advance on ended.
    video.loop = !multi;

    if (urlRef.current === current.url) {
      void playSafe(video);
      return;
    }

    urlRef.current = current.url;
    lastTickRef.current = { time: -1, at: Date.now() };
    video.src = current.url;

    const onReady = () => {
      void playSafe(video);
      lastTickRef.current = { time: video.currentTime, at: Date.now() };
    };
    video.addEventListener("loadeddata", onReady, { once: true });
    video.load();

    return () => video.removeEventListener("loadeddata", onReady);
  }, [current, multi]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onEnded = () => {
      if (!multi) {
        try {
          video.currentTime = 0;
        } catch {
          // ignore
        }
        void playSafe(video);
        return;
      }
      setIndex((i) => (i + 1) % items.length);
    };

    const onPause = () => {
      window.setTimeout(() => void playSafe(video), 100);
    };

    const onWaiting = () => {
      window.setTimeout(() => void playSafe(video), 300);
    };

    video.addEventListener("ended", onEnded);
    video.addEventListener("pause", onPause);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("stalled", onWaiting);

    const watchdog = window.setInterval(() => {
      if (!video.src) return;

      if (video.paused) {
        void playSafe(video);
        return;
      }

      const now = Date.now();
      const ct = video.currentTime;
      const last = lastTickRef.current;

      if (last.time < 0 || Math.abs(ct - last.time) > 0.1) {
        lastTickRef.current = { time: ct, at: now };
        return;
      }

      // Frozen playhead — soft restart only, never wipe src.
      if (now - last.at >= 4000) {
        try {
          video.currentTime = 0;
        } catch {
          // ignore
        }
        void playSafe(video);
        lastTickRef.current = { time: 0, at: now };
      }
    }, 1000);

    return () => {
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("stalled", onWaiting);
      window.clearInterval(watchdog);
    };
  }, [current, items.length, multi]);

  useEffect(() => {
    const block = (event: KeyboardEvent) => {
      const keys = [
        "MediaPlayPause",
        "MediaPause",
        "MediaStop",
        " ",
        "Spacebar",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "Escape",
        "Backspace",
      ];
      if (keys.includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        const video = videoRef.current;
        if (video) void playSafe(video);
      }
    };
    window.addEventListener("keydown", block, true);
    return () => window.removeEventListener("keydown", block, true);
  }, []);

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
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          objectFit: "cover",
          objectPosition: "center center",
          background: "#000",
        }}
        playsInline
        autoPlay
        muted
        loop
        preload="auto"
        controls={false}
        disablePictureInPicture
      />
    </main>
  );
}

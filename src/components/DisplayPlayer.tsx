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

async function playVideo(video: HTMLVideoElement) {
  try {
    video.muted = false;
    await video.play();
  } catch {
    try {
      video.muted = true;
      await video.play();
    } catch {
      window.setTimeout(() => {
        void video.play().catch(() => undefined);
      }, 800);
    }
  }
}

/**
 * Stable kiosk player: one looping video, inverted (180°) in the file-display sense.
 * No mount-stage resizing — avoids stretch/jump. Video itself is shown upside-down.
 */
export default function DisplayPlayer({ screenId: forcedScreen }: { screenId?: ScreenId }) {
  const screenId = useScreenId(forcedScreen);
  const videoRef = useRef<HTMLVideoElement>(null);
  const currentUrlRef = useRef("");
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
          prev.every((item, i) => item.id === nextItems[i]?.id && item.url === nextItems[i]?.url);
        return same ? prev : nextItems;
      });
      setIndex((current) =>
        nextItems.length ? Math.min(current, nextItems.length - 1) : 0,
      );
    } catch {
      // keep last playlist
    }
  }, [screenId]);

  useEffect(() => {
    void loadPlaylist();
    const timer = window.setInterval(() => void loadPlaylist(), 30_000);
    return () => window.clearInterval(timer);
  }, [loadPlaylist]);

  const current = items[index];
  const single = items.length <= 1;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !current) return;

    video.loop = single;
    video.setAttribute("playsinline", "true");
    video.setAttribute("webkit-playsinline", "true");

    if (currentUrlRef.current !== current.url) {
      currentUrlRef.current = current.url;
      video.src = current.url;
      video.load();
    }

    void playVideo(video);
  }, [current, single]);

  const goNext = () => {
    const video = videoRef.current;
    if (!items.length) return;
    if (single) {
      if (video) {
        try {
          video.currentTime = 0;
        } catch {
          // ignore
        }
        void playVideo(video);
      }
      return;
    }
    setIndex((currentIndex) => (currentIndex + 1) % items.length);
  };

  return (
    <main
      className="display-root"
      style={{
        position: "fixed",
        inset: 0,
        overflow: "hidden",
        background: "#000",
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
          // Invert video only — no stage resize / mount math
          transform: "rotate(180deg)",
          transformOrigin: "center center",
        }}
        playsInline
        autoPlay
        muted
        preload="auto"
        controls={false}
        disablePictureInPicture
        onEnded={goNext}
        onEmptied={() => {
          const video = videoRef.current;
          if (video && currentUrlRef.current) void playVideo(video);
        }}
      />
    </main>
  );
}

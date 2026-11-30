"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useScreenId } from "@/hooks/useScreenId";
import type { ScreenId } from "@/lib/screens";
import { normalizeMountRotation, type Rotation } from "@/lib/types";

type DisplayItem = {
  id: string;
  url: string;
  originalName: string;
  mimeType: string;
};

type StageLayout = {
  width: number;
  height: number;
  transform: string;
};

function layoutForMount(mount: Rotation, vw: number, vh: number): StageLayout {
  if (mount === 90) {
    return {
      width: vh,
      height: vw,
      transform: `translateX(${vw}px) rotate(90deg)`,
    };
  }
  if (mount === 270) {
    return {
      width: vh,
      height: vw,
      transform: `translateY(${vh}px) rotate(270deg)`,
    };
  }
  if (mount === 180) {
    return {
      width: vw,
      height: vh,
      transform: "rotate(180deg)",
    };
  }
  return {
    width: vw,
    height: vh,
    transform: "none",
  };
}

function readViewport() {
  const w = window.innerWidth || document.documentElement.clientWidth || 1920;
  const h = window.innerHeight || document.documentElement.clientHeight || 1080;
  return { w, h };
}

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

export default function DisplayPlayer({ screenId: forcedScreen }: { screenId?: ScreenId }) {
  const screenId = useScreenId(forcedScreen);
  const videoRef = useRef<HTMLVideoElement>(null);
  const lockedViewport = useRef<{ w: number; h: number } | null>(null);
  const [viewport, setViewport] = useState({ w: 1920, h: 1080 });
  const [items, setItems] = useState<DisplayItem[]>([]);
  const [index, setIndex] = useState(0);
  const [mountRotation, setMountRotation] = useState<Rotation>(180);
  const currentUrlRef = useRef<string>("");

  // Lock screen size once — TV chrome resize was stretching the video.
  useEffect(() => {
    const lock = () => {
      const next = readViewport();
      if (!lockedViewport.current) {
        lockedViewport.current = next;
        setViewport(next);
        return;
      }
      const prev = lockedViewport.current;
      const delta = Math.abs(next.w - prev.w) + Math.abs(next.h - prev.h);
      // Only accept large, intentional changes (e.g. real resolution switch)
      if (delta >= 80) {
        lockedViewport.current = next;
        setViewport(next);
      }
    };

    lock();
    window.setTimeout(lock, 300);
    window.setTimeout(lock, 1000);
    window.addEventListener("resize", lock);
    return () => window.removeEventListener("resize", lock);
  }, []);

  const loadPlaylist = useCallback(async () => {
    try {
      const res = await fetch(`/api/playlist?screen=${screenId}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        items: DisplayItem[];
        mountRotation?: Rotation;
      };
      const nextItems = data.items || [];
      setMountRotation(normalizeMountRotation(data.mountRotation));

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

  const stage = useMemo(
    () => layoutForMount(mountRotation, viewport.w, viewport.h),
    [mountRotation, viewport.h, viewport.w],
  );

  // Attach / swap source only when URL actually changes — avoids black/stretch flashes.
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
        width: viewport.w,
        height: viewport.h,
        overflow: "hidden",
        background: "#000",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: stage.width,
          height: stage.height,
          transform: stage.transform,
          transformOrigin: "top left",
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
          preload="auto"
          controls={false}
          disablePictureInPicture
          onEnded={goNext}
          onEmptied={() => {
            // prevent blank frame: try resume current
            const video = videoRef.current;
            if (video && currentUrlRef.current) void playVideo(video);
          }}
        />
      </div>
    </main>
  );
}

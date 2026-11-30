"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useScreenId } from "@/hooks/useScreenId";
import type { ScreenId } from "@/lib/screens";
import {
  normalizeMountRotation,
  normalizeRotation,
  type Rotation,
} from "@/lib/types";

type DisplayItem = {
  id: string;
  url: string;
  originalName: string;
  mimeType: string;
  rotation?: Rotation;
};

type StageLayout = {
  width: number;
  height: number;
  transform: string;
};

function layoutForMount(mount: Rotation, vw: number, vh: number): StageLayout {
  // Portrait-mounted TV + landscape OS: rotate the full stage with pixel sizes
  // (vh/vw + CSS-only transforms fail on many Smart TV browsers).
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

export default function DisplayPlayer({ screenId: forcedScreen }: { screenId?: ScreenId }) {
  const screenId = useScreenId(forcedScreen);
  const [ready, setReady] = useState(Boolean(forcedScreen));
  const videoRef = useRef<HTMLVideoElement>(null);
  const [items, setItems] = useState<DisplayItem[]>([]);
  const [index, setIndex] = useState(0);
  const [mountRotation, setMountRotation] = useState<Rotation>(90);
  const [viewport, setViewport] = useState({ w: 1920, h: 1080 });

  useEffect(() => {
    setReady(true);
  }, [screenId]);

  useEffect(() => {
    const measure = () => {
      setViewport({
        w: window.innerWidth || document.documentElement.clientWidth || 1920,
        h: window.innerHeight || document.documentElement.clientHeight || 1080,
      });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    const timer = window.setInterval(measure, 2000);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
      window.clearInterval(timer);
    };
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
      setMountRotation(normalizeMountRotation(data.mountRotation));
      setItems(data.items);
      setIndex((current) =>
        data.items.length ? Math.min(current, data.items.length - 1) : 0,
      );
    } catch {
      // keep last known playlist
    }
  }, [screenId]);

  useEffect(() => {
    if (!ready) return;
    void loadPlaylist();
    const timer = window.setInterval(() => void loadPlaylist(), 10_000);
    return () => window.clearInterval(timer);
  }, [loadPlaylist, ready]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !items.length) return;

    const play = async () => {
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
          }, 1000);
        }
      }
    };

    void play();
  }, [items, index, mountRotation, viewport]);

  const goNext = () => {
    if (!items.length) return;
    setIndex((current) => (current + 1) % items.length);
  };

  const current = items[index];
  // With mount rotation active, ignore per-video rotation to avoid double-spin
  // (admin "video 90" + "mount 90" was keeping content looking landscape).
  const itemRotation =
    mountRotation === 0 ? normalizeRotation(current?.rotation) : 0;

  const stage = useMemo(
    () => layoutForMount(mountRotation, viewport.w, viewport.h),
    [mountRotation, viewport.h, viewport.w],
  );

  return (
    <main
      className="display-root"
      style={{ width: viewport.w, height: viewport.h }}
    >
      <div
        className="display-stage"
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
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {current && (
          <video
            key={`${current.id}-${mountRotation}-${itemRotation}-${stage.width}x${stage.height}`}
            ref={videoRef}
            className="display-video"
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              background: "#000",
              transform: itemRotation ? `rotate(${itemRotation}deg)` : "none",
              transformOrigin: "center center",
            }}
            src={current.url}
            playsInline
            autoPlay
            muted
            preload="auto"
            controls={false}
            disablePictureInPicture
            onEnded={goNext}
            onError={goNext}
            onLoadedData={() => {
              const video = videoRef.current;
              if (!video) return;
              video.muted = false;
              void video.play().catch(() => {
                video.muted = true;
                void video.play().catch(() => undefined);
              });
            }}
          />
        )}
      </div>
    </main>
  );
}

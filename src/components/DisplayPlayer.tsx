"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useScreenId } from "@/hooks/useScreenId";
import type { ScreenId } from "@/lib/screens";
import { normalizeRotation, type Rotation } from "@/lib/types";

type DisplayItem = {
  id: string;
  url: string;
  originalName: string;
  mimeType: string;
  rotation?: Rotation;
};

export default function DisplayPlayer({ screenId: forcedScreen }: { screenId?: ScreenId }) {
  const screenId = useScreenId(forcedScreen);
  const [ready, setReady] = useState(Boolean(forcedScreen));
  const videoRef = useRef<HTMLVideoElement>(null);
  const [items, setItems] = useState<DisplayItem[]>([]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    // Port-based resolution finishes after mount when forcedScreen is absent.
    setReady(true);
  }, [screenId]);

  const loadPlaylist = useCallback(async () => {
    try {
      const res = await fetch(`/api/playlist?screen=${screenId}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { items: DisplayItem[]; screenId?: string };
      setItems(data.items);
      setIndex((current) =>
        data.items.length ? Math.min(current, data.items.length - 1) : 0,
      );
    } catch {
      // keep last known playlist; screen stays black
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
  }, [items, index]);

  const goNext = () => {
    if (!items.length) return;
    setIndex((current) => (current + 1) % items.length);
  };

  const current = items[index];
  const rotation = normalizeRotation(current?.rotation);

  return (
    <main className="display-root">
      {current && (
        <video
          key={`${current.id}-${rotation}`}
          ref={videoRef}
          className="display-video"
          style={{ transform: `rotate(${rotation}deg)` }}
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
    </main>
  );
}

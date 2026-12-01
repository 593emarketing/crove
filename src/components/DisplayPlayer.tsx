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
    }, 400);
  }
}

/**
 * Kiosk player: download each clip once as a Blob, then loop locally.
 * Avoids Smart-TV stalls from chunked Range responses and black flashes
 * from reloading network URLs on every recovery.
 */
export default function DisplayPlayer({
  screenId: forcedScreen,
}: {
  screenId?: ScreenId;
}) {
  const screenId = useScreenId(forcedScreen);
  const videoRef = useRef<HTMLVideoElement>(null);
  const blobUrlRef = useRef<string | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const lastTickRef = useRef({ time: -1, at: 0 });
  const [items, setItems] = useState<DisplayItem[]>([]);
  const [index, setIndex] = useState(0);
  const [blobEpoch, setBlobEpoch] = useState(0);

  const revokeBlob = useCallback(() => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  }, []);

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

  useEffect(() => () => revokeBlob(), [revokeBlob]);

  const current = items[index];

  // Fetch current clip into a local blob URL (seamless loops, no network seeks).
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !current) return;

    let cancelled = false;

    const attach = async () => {
      if (activeIdRef.current === current.id && blobUrlRef.current) {
        void playSafe(video);
        return;
      }

      try {
        const res = await fetch(current.url, { cache: "reload" });
        if (!res.ok) throw new Error(`media ${res.status}`);
        const blob = await res.blob();
        if (cancelled) return;

        const nextUrl = URL.createObjectURL(blob);
        revokeBlob();
        blobUrlRef.current = nextUrl;
        activeIdRef.current = current.id;
        lastTickRef.current = { time: -1, at: Date.now() };

        video.loop = true;
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";
        video.disablePictureInPicture = true;
        video.src = nextUrl;
        video.load();

        const onReady = () => {
          if (cancelled) return;
          void playSafe(video);
          lastTickRef.current = { time: video.currentTime, at: Date.now() };
        };
        video.addEventListener("loadeddata", onReady, { once: true });
      } catch {
        if (cancelled) return;
        // Retry shortly without blanking forever.
        window.setTimeout(() => {
          if (!cancelled) setBlobEpoch((n) => n + 1);
        }, 1500);
      }
    };

    void attach();
    return () => {
      cancelled = true;
    };
  }, [current, blobEpoch, revokeBlob]);

  // Advance playlist when multiple items; keep single-item on native loop.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onEnded = () => {
      if (items.length <= 1) {
        try {
          video.currentTime = 0;
        } catch {
          // ignore
        }
        void playSafe(video);
        return;
      }
      setIndex((i) => (i + 1) % items.length);
      activeIdRef.current = null; // force next blob fetch
    };

    const onPause = () => {
      window.setTimeout(() => void playSafe(video), 80);
    };

    video.addEventListener("ended", onEnded);
    video.addEventListener("pause", onPause);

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

      // Local blob still frozen > 3s → soft seek; if that fails, re-fetch blob.
      if (now - last.at >= 3000) {
        try {
          video.currentTime = 0;
        } catch {
          activeIdRef.current = null;
          setBlobEpoch((n) => n + 1);
          return;
        }
        void playSafe(video);
        lastTickRef.current = { time: 0, at: now };

        window.setTimeout(() => {
          if (Math.abs(video.currentTime) < 0.05 && video.paused) {
            activeIdRef.current = null;
            setBlobEpoch((n) => n + 1);
          } else if (
            Number.isFinite(video.duration) &&
            video.duration > 1 &&
            video.currentTime > video.duration - 0.5
          ) {
            activeIdRef.current = null;
            setBlobEpoch((n) => n + 1);
          } else {
            lastTickRef.current = { time: video.currentTime, at: Date.now() };
          }
        }, 600);
      }
    }, 1000);

    return () => {
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("pause", onPause);
      window.clearInterval(watchdog);
    };
  }, [current, items.length]);

  useEffect(() => {
    const block = (event: KeyboardEvent) => {
      const keys = [
        "MediaPlayPause",
        "MediaPause",
        "MediaStop",
        " ",
        "Spacebar",
        "k",
        "K",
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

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
  try {
    video.muted = false;
    await video.play();
  } catch {
    try {
      video.muted = true;
      await video.play();
    } catch {
      // TV browsers sometimes need a delayed retry
      window.setTimeout(() => {
        void video.play().catch(() => undefined);
      }, 500);
    }
  }
}

/**
 * Stable TV kiosk player (remote-friendly):
 * - one video element, native loop
 * - never clears src while playing (no black flash)
 * - auto-resume if remote/browser pauses or stalls
 * - start from 0 first; soft phase desync only after playback proves seek works
 */
export default function DisplayPlayer({
  screenId: forcedScreen,
}: {
  screenId?: ScreenId;
}) {
  const screenId = useScreenId(forcedScreen);
  const videoRef = useRef<HTMLVideoElement>(null);
  const urlRef = useRef("");
  const phaseAppliedRef = useRef(false);
  const lastTickRef = useRef({ time: 0, at: 0 });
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
      // keep last known playlist — never blank the screen
    }
  }, [screenId]);

  useEffect(() => {
    void loadPlaylist();
    const timer = window.setInterval(() => void loadPlaylist(), 60_000);
    return () => window.clearInterval(timer);
  }, [loadPlaylist]);

  const current = items[index];
  const single = items.length <= 1;
  // TV1 and TV2 must not show the same moment even with similar clips.
  const phaseOffsetRatio = screenId === "2" ? 0.5 : 0;

  const tryPhaseOnce = useCallback(
    (video: HTMLVideoElement) => {
      if (phaseAppliedRef.current) return;
      if (!Number.isFinite(video.duration) || video.duration <= 1) return;

      const wall = Date.now() / 1000;
      const target =
        (wall + video.duration * phaseOffsetRatio) % video.duration;

      // Skip tiny seeks — avoid interrupting a healthy start-from-zero playhead.
      if (target < 1.5 && phaseOffsetRatio === 0) {
        phaseAppliedRef.current = true;
        return;
      }

      const before = video.currentTime;
      try {
        video.currentTime = target;
      } catch {
        phaseAppliedRef.current = true;
        return;
      }

      // If seek did not stick (common on cheap TVs), stay on linear playback.
      window.setTimeout(() => {
        const moved =
          Number.isFinite(video.currentTime) &&
          Math.abs(video.currentTime - before) > 0.4;
        if (!moved) {
          try {
            video.currentTime = 0;
          } catch {
            // ignore
          }
          void playSafe(video);
        }
        phaseAppliedRef.current = true;
      }, 400);
    },
    [phaseOffsetRatio],
  );

  // Bind source only when URL changes.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !current) return;

    video.loop = true;
    video.playsInline = true;
    video.preload = "auto";
    video.disablePictureInPicture = true;
    video.setAttribute("playsinline", "true");
    video.setAttribute("webkit-playsinline", "true");
    video.setAttribute("x5-playsinline", "true");
    video.setAttribute("x5-video-player-type", "h5");
    video.setAttribute("x5-video-player-fullscreen", "true");

    const onReady = () => {
      void playSafe(video);
      // Desync after a short healthy play — never block first paint/seek wrongly.
      window.setTimeout(() => tryPhaseOnce(video), 1200);
    };

    if (urlRef.current !== current.url) {
      urlRef.current = current.url;
      phaseAppliedRef.current = false;
      lastTickRef.current = { time: 0, at: Date.now() };
      video.src = current.url;
      video.load();
      video.addEventListener("loadeddata", onReady, { once: true });
    } else {
      void playSafe(video);
    }

    return () => video.removeEventListener("loadeddata", onReady);
  }, [current, tryPhaseOnce]);

  // Keep playing forever: remote pause / stall / ended + frozen-playhead recovery.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const resume = () => {
      void playSafe(video);
    };

    const onPause = () => {
      window.setTimeout(resume, 50);
    };

    const onEnded = () => {
      if (single || items.length <= 1) {
        try {
          video.currentTime = 0;
        } catch {
          // ignore
        }
        resume();
        return;
      }
      setIndex((i) => (i + 1) % items.length);
    };

    const onWaiting = () => {
      window.setTimeout(resume, 200);
    };

    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onEnded);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("stalled", onWaiting);
    video.addEventListener("suspend", resume);
    video.addEventListener("error", resume);

    const watchdog = window.setInterval(() => {
      if (video.paused) {
        resume();
        return;
      }

      const now = Date.now();
      const ct = video.currentTime;
      const last = lastTickRef.current;

      if (Math.abs(ct - last.time) > 0.15) {
        lastTickRef.current = { time: ct, at: now };
        return;
      }

      // Playhead frozen > 4s while "playing" → hard restart from 0 (no phase).
      if (now - last.at > 4000 && video.readyState >= 2) {
        phaseAppliedRef.current = true; // don't re-seek into a broken range
        try {
          video.currentTime = 0;
        } catch {
          // ignore
        }
        lastTickRef.current = { time: 0, at: now };
        resume();
      }
    }, 1000);

    return () => {
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("stalled", onWaiting);
      video.removeEventListener("suspend", resume);
      video.removeEventListener("error", resume);
      window.clearInterval(watchdog);
    };
  }, [current, items.length, single]);

  // Block remote keys that pause / seek / open menus when possible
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
      {current && <link rel="preload" as="video" href={current.url} />}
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

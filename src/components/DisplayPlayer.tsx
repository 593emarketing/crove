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
  // Keep muted — unmuted autoplay is the #1 pause source on Smart TVs.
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

function withReloadToken(url: string, token: number) {
  const join = url.includes("?") ? "&" : "?";
  return `${url}${join}r=${token}`;
}

/**
 * Kiosk player tuned for cheap TV browsers:
 * - manual loop (native loop often freezes on last frame)
 * - no mid-playback seeking / phase desync
 * - frozen playhead → soft restart, then hard src reload
 */
export default function DisplayPlayer({
  screenId: forcedScreen,
}: {
  screenId?: ScreenId;
}) {
  const screenId = useScreenId(forcedScreen);
  const videoRef = useRef<HTMLVideoElement>(null);
  const urlRef = useRef("");
  const reloadTokenRef = useRef(0);
  const restartingRef = useRef(false);
  const lastTickRef = useRef({ time: -1, at: 0 });
  const softRecoveriesRef = useRef(0);
  const [items, setItems] = useState<DisplayItem[]>([]);
  const [index, setIndex] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);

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

  const hardReload = useCallback(() => {
    reloadTokenRef.current += 1;
    softRecoveriesRef.current = 0;
    lastTickRef.current = { time: -1, at: Date.now() };
    setReloadToken(reloadTokenRef.current);
  }, []);

  const restartClip = useCallback(
    async (video: HTMLVideoElement, reason: string) => {
      if (restartingRef.current) return;
      restartingRef.current = true;
      try {
        // Prefer seamless loop; if seek fails TV stays stuck — hard reload.
        if (Number.isFinite(video.duration) && video.duration > 0) {
          try {
            video.currentTime = 0.001;
          } catch {
            hardReload();
            return;
          }
        }
        await playSafe(video);
        lastTickRef.current = { time: video.currentTime, at: Date.now() };

        window.setTimeout(() => {
          const duration = video.duration;
          const stuckNearEnd =
            Number.isFinite(duration) &&
            duration > 1 &&
            video.currentTime > duration - 1;
          const stillFrozen =
            reason === "freeze" &&
            Math.abs(video.currentTime - lastTickRef.current.time) < 0.1;

          if (stuckNearEnd || stillFrozen) {
            hardReload();
            return;
          }

          if (reason === "freeze") {
            softRecoveriesRef.current += 1;
            if (softRecoveriesRef.current >= 2) hardReload();
          } else {
            softRecoveriesRef.current = 0;
          }
        }, 500);
      } finally {
        window.setTimeout(() => {
          restartingRef.current = false;
        }, 300);
      }
    },
    [hardReload],
  );

  // Bind / rebind source.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !current) return;

    // Manual loop only — native loop freezes on many Tizen/WebOS builds.
    video.loop = false;
    video.playsInline = true;
    video.muted = true;
    video.preload = "auto";
    video.disablePictureInPicture = true;
    video.setAttribute("playsinline", "true");
    video.setAttribute("webkit-playsinline", "true");
    video.setAttribute("muted", "true");

    const src = withReloadToken(current.url, reloadToken);
    const onReady = () => {
      void playSafe(video);
      lastTickRef.current = { time: video.currentTime, at: Date.now() };
    };

    if (urlRef.current !== src) {
      urlRef.current = src;
      restartingRef.current = false;
      softRecoveriesRef.current = 0;
      lastTickRef.current = { time: -1, at: Date.now() };
      video.src = src;
      video.load();
      video.addEventListener("loadeddata", onReady, { once: true });
    } else {
      void playSafe(video);
    }

    return () => video.removeEventListener("loadeddata", onReady);
  }, [current, reloadToken]);

  // Loop + stall recovery.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const resume = () => {
      void playSafe(video);
    };

    const onPause = () => {
      if (restartingRef.current) return;
      window.setTimeout(resume, 80);
    };

    const onEnded = () => {
      if (single || items.length <= 1) {
        void restartClip(video, "ended");
        return;
      }
      setIndex((i) => (i + 1) % items.length);
    };

    // Pre-emptive loop: some TVs never fire `ended` and freeze on last frame.
    const onTimeUpdate = () => {
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration < 1) return;
      if (duration - video.currentTime <= 0.35) {
        void restartClip(video, "near-end");
      }
    };

    const onWaiting = () => {
      window.setTimeout(resume, 200);
    };

    const onError = () => {
      hardReload();
    };

    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onEnded);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("stalled", onWaiting);
    video.addEventListener("error", onError);

    const watchdog = window.setInterval(() => {
      if (restartingRef.current) return;

      if (video.paused) {
        resume();
        return;
      }

      const now = Date.now();
      const ct = video.currentTime;
      const last = lastTickRef.current;

      if (last.time < 0 || Math.abs(ct - last.time) > 0.12) {
        lastTickRef.current = { time: ct, at: now };
        return;
      }

      // Playhead frozen while "playing".
      if (now - last.at >= 2500) {
        void restartClip(video, "freeze");
      }
    }, 800);

    // Periodic health nudge every 30s — cheap TVs drift into silent pause.
    const keepalive = window.setInterval(() => {
      if (!video.paused) return;
      resume();
    }, 30_000);

    return () => {
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("stalled", onWaiting);
      video.removeEventListener("error", onError);
      window.clearInterval(watchdog);
      window.clearInterval(keepalive);
    };
  }, [current, hardReload, items.length, restartClip, single]);

  // Block remote keys that pause / seek / open menus.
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
      {current && (
        <link
          rel="preload"
          as="video"
          href={withReloadToken(current.url, reloadToken)}
        />
      )}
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
      />
    </main>
  );
}

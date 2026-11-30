"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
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

async function playVideo(video: HTMLVideoElement) {
  try {
    video.muted = false;
    await video.play();
  } catch {
    try {
      video.muted = true;
      await video.play();
    } catch {
      // retry shortly on stubborn TV browsers
      window.setTimeout(() => {
        void video.play().catch(() => undefined);
      }, 500);
    }
  }
}

export default function DisplayPlayer({ screenId: forcedScreen }: { screenId?: ScreenId }) {
  const screenId = useScreenId(forcedScreen);
  const [ready, setReady] = useState(Boolean(forcedScreen));
  const activeRef = useRef<HTMLVideoElement>(null);
  const nextRef = useRef<HTMLVideoElement>(null);
  const [items, setItems] = useState<DisplayItem[]>([]);
  const [index, setIndex] = useState(0);
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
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

  const current = items[index];
  const single = items.length === 1;
  const itemRotation =
    mountRotation === 0 ? normalizeRotation(current?.rotation) : 0;

  const stage = useMemo(
    () => layoutForMount(mountRotation, viewport.w, viewport.h),
    [mountRotation, viewport.h, viewport.w],
  );

  // Keep the visible video playing; never blank the screen between loops/switches.
  useEffect(() => {
    if (!current) return;
    const video = activeSlot === 0 ? activeRef.current : nextRef.current;
    if (!video) return;
    video.loop = single;
    if (video.getAttribute("src") !== current.url) {
      video.src = current.url;
      video.load();
    }
    void playVideo(video);
  }, [activeSlot, current, single, mountRotation, viewport.w, viewport.h]);

  const goNext = useCallback(() => {
    if (items.length <= 1) {
      // single video: HTML loop handles restart; keep playing if loop missed
      const video = activeSlot === 0 ? activeRef.current : nextRef.current;
      if (video) {
        video.currentTime = 0;
        void playVideo(video);
      }
      return;
    }

    const nextIndex = (index + 1) % items.length;
    const nextItem = items[nextIndex];
    if (!nextItem) return;

    const incomingSlot: 0 | 1 = activeSlot === 0 ? 1 : 0;
    const incoming = incomingSlot === 0 ? activeRef.current : nextRef.current;
    if (!incoming) {
      setIndex(nextIndex);
      return;
    }

    const reveal = () => {
      void playVideo(incoming).then(() => {
        setActiveSlot(incomingSlot);
        setIndex(nextIndex);
      });
    };

    incoming.onloadeddata = () => {
      incoming.onloadeddata = null;
      reveal();
    };
    incoming.onerror = () => {
      incoming.onerror = null;
      setIndex(nextIndex);
      setActiveSlot(incomingSlot);
    };

    incoming.src = nextItem.url;
    incoming.load();
    // If already buffered enough, reveal immediately
    if (incoming.readyState >= 2) reveal();
  }, [activeSlot, index, items]);

  const videoStyle: CSSProperties = {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    objectFit: "contain",
    background: "#000",
    transform: itemRotation ? `rotate(${itemRotation}deg)` : "none",
    transformOrigin: "center center",
  };

  return (
    <main
      className="display-root"
      style={{ width: viewport.w, height: viewport.h, background: "#000" }}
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
        }}
      >
        <video
          ref={activeRef}
          style={{
            ...videoStyle,
            opacity: current && activeSlot === 0 ? 1 : 0,
            zIndex: activeSlot === 0 ? 2 : 1,
          }}
          playsInline
          autoPlay
          muted
          preload="auto"
          controls={false}
          disablePictureInPicture
          onEnded={goNext}
        />
        <video
          ref={nextRef}
          style={{
            ...videoStyle,
            opacity: current && activeSlot === 1 ? 1 : 0,
            zIndex: activeSlot === 1 ? 2 : 1,
          }}
          playsInline
          autoPlay
          muted
          preload="auto"
          controls={false}
          disablePictureInPicture
          onEnded={goNext}
        />
      </div>
    </main>
  );
}

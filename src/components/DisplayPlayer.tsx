"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ScreenId } from "@/lib/screens";
import { normalizeRotation, type Rotation } from "@/lib/types";

type DisplayItem = {
  id: string;
  url: string;
  originalName: string;
  mimeType: string;
  rotation?: Rotation;
};

export default function DisplayPlayer({ screenId }: { screenId: ScreenId }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [items, setItems] = useState<DisplayItem[]>([]);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<"loading" | "empty" | "playing" | "error">(
    "loading",
  );
  const [needsTap, setNeedsTap] = useState(false);

  const loadPlaylist = useCallback(async () => {
    try {
      const res = await fetch(`/api/playlist?screen=${screenId}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("playlist");
      const data = (await res.json()) as { items: DisplayItem[] };
      setItems(data.items);
      setStatus(data.items.length ? "playing" : "empty");
      setIndex((current) =>
        data.items.length ? Math.min(current, data.items.length - 1) : 0,
      );
    } catch {
      setStatus("error");
    }
  }, [screenId]);

  useEffect(() => {
    void loadPlaylist();
    const timer = window.setInterval(() => void loadPlaylist(), 60_000);
    return () => window.clearInterval(timer);
  }, [loadPlaylist]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !items.length) return;

    const current = items[index];
    if (!current) return;

    const play = async () => {
      try {
        video.muted = false;
        await video.play();
        setNeedsTap(false);
        setStatus("playing");
      } catch {
        try {
          video.muted = true;
          await video.play();
          setNeedsTap(true);
          setStatus("playing");
        } catch {
          setNeedsTap(true);
        }
      }
    };

    void play();
  }, [items, index]);

  const goNext = () => {
    if (!items.length) return;
    setIndex((current) => (current + 1) % items.length);
  };

  const unlockAudio = async () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    try {
      await video.play();
      setNeedsTap(false);
    } catch {
      // keep overlay
    }
  };

  const current = items[index];
  const rotation = normalizeRotation(current?.rotation);

  return (
    <main className="display-root" onClick={() => void unlockAudio()}>
      {status === "loading" && <p className="display-message">Yükleniyor…</p>}
      {status === "empty" && (
        <p className="display-message">
          TV {screenId} — henüz video yok.
          <br />
          <span>/admin panelinden bu ekrana video yükleyin</span>
        </p>
      )}
      {status === "error" && (
        <p className="display-message">Bağlantı hatası. Yeniden deneniyor…</p>
      )}

      {current && (
        <video
          key={`${current.id}-${rotation}`}
          ref={videoRef}
          className={`display-video rot-${rotation}`}
          src={current.url}
          playsInline
          autoPlay
          preload="auto"
          onEnded={goNext}
          onError={goNext}
        />
      )}

      {needsTap && (
        <button type="button" className="display-unlock" onClick={() => void unlockAudio()}>
          Ses için dokunun / Enter
        </button>
      )}
    </main>
  );
}

"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { SCREENS, type ScreenId } from "@/lib/screens";
import {
  nextRotation,
  normalizeRotation,
  type Playlist,
  type PlaylistItem,
} from "@/lib/types";

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AdminPanel() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [screenId, setScreenId] = useState<ScreenId>("1");
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");

  const active = SCREENS.find((screen) => screen.id === screenId) || SCREENS[0];

  const refreshAuth = useCallback(async () => {
    const res = await fetch("/api/auth");
    const data = (await res.json()) as { authenticated: boolean };
    setAuthed(data.authenticated);
  }, []);

  const loadPlaylist = useCallback(async () => {
    const res = await fetch(`/api/playlist?all=1&screen=${screenId}`, {
      cache: "no-store",
    });
    if (!res.ok) {
      setAuthed(false);
      return;
    }
    setPlaylist((await res.json()) as Playlist);
  }, [screenId]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    if (authed) void loadPlaylist();
  }, [authed, loadPlaylist]);

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setLoginError("");
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      setLoginError("Şifre hatalı");
      return;
    }
    setPassword("");
    setAuthed(true);
  };

  const logout = async () => {
    await fetch("/api/auth", { method: "DELETE" });
    setAuthed(false);
    setPlaylist(null);
  };

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setMessage("");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("screen", screenId);
      const res = await fetch("/api/videos", { method: "POST", body: form });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error || "Yükleme başarısız");
      }
      setMessage(`${file.name} → ${active.label} (:${active.port}) yüklendi`);
      await loadPlaylist();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Yükleme hatası");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  const patchItem = async (item: PlaylistItem, patch: Partial<PlaylistItem>) => {
    const res = await fetch("/api/playlist", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        screen: screenId,
        items: [{ id: item.id, ...patch }],
      }),
    });
    if (res.ok) setPlaylist((await res.json()) as Playlist);
  };

  const move = async (item: PlaylistItem, direction: -1 | 1) => {
    if (!playlist) return;
    const sorted = [...playlist.items].sort((a, b) => a.order - b.order);
    const index = sorted.findIndex((entry) => entry.id === item.id);
    const target = index + direction;
    if (target < 0 || target >= sorted.length) return;
    const swapped = [...sorted];
    const temp = swapped[index];
    swapped[index] = swapped[target];
    swapped[target] = temp;
    const res = await fetch("/api/playlist", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        screen: screenId,
        items: swapped.map((entry, order) => ({ id: entry.id, order })),
      }),
    });
    if (res.ok) setPlaylist((await res.json()) as Playlist);
  };

  const remove = async (item: PlaylistItem) => {
    if (!confirm(`${item.originalName} silinsin mi?`)) return;
    const res = await fetch(`/api/videos?id=${item.id}&screen=${screenId}`, {
      method: "DELETE",
    });
    if (res.ok) await loadPlaylist();
  };

  if (authed === null) {
    return <p className="admin-muted">Kontrol ediliyor…</p>;
  }

  if (!authed) {
    return (
      <form className="admin-login" onSubmit={(e) => void login(e)}>
        <h1>Crove Admin</h1>
        <p>Video menü yönetimine giriş</p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Admin şifresi"
          autoFocus
        />
        {loginError && <p className="admin-error">{loginError}</p>}
        <button type="submit">Giriş</button>
      </form>
    );
  }

  const items = [...(playlist?.items || [])].sort((a, b) => a.order - b.order);

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div>
          <h1>Crove Admin</h1>
          <p>İki TV için ayrı playlist — domain gelene kadar IP:port</p>
        </div>
        <button type="button" className="ghost" onClick={() => void logout()}>
          Çıkış
        </button>
      </header>

      <div className="screen-tabs">
        {SCREENS.map((screen) => (
          <button
            key={screen.id}
            type="button"
            className={screen.id === screenId ? "active" : ""}
            onClick={() => {
              setScreenId(screen.id);
              setMessage("");
            }}
          >
            {screen.label} · :{screen.port}
          </button>
        ))}
      </div>

      <section className="admin-card">
        <h2>{active.label} ekranı</h2>
        <p className="admin-muted">
          TV adresi:{" "}
          <a href={`http://SUNUCU_IP:${active.port}/display`} target="_blank" rel="noreferrer">
            http://IP:{active.port}/display
          </a>
          {" · "}
          <a href={`http://127.0.0.1:${active.port}/display`} target="_blank" rel="noreferrer">
            Önizleme yolu
          </a>
        </p>
      </section>

      <section className="admin-card">
        <h2>Video yükle → {active.label}</h2>
        <p className="admin-muted">mp4 / webm / mov — dikey TV için portrait video önerilir.</p>
        <label className="upload-btn">
          {uploading ? "Yükleniyor…" : `${active.label} için dosya seç`}
          <input
            type="file"
            accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"
            disabled={uploading}
            onChange={(e) => void upload(e)}
            hidden
          />
        </label>
        {message && <p className="admin-message">{message}</p>}
      </section>

      <section className="admin-card">
        <h2>
          {active.label} playlist ({items.length})
        </h2>
        {!items.length && <p className="admin-muted">Bu ekranda henüz video yok.</p>}
        <ul className="admin-list">
          {items.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.originalName}</strong>
                <span>
                  {formatSize(item.size)} · {normalizeRotation(item.rotation)}°
                </span>
              </div>
              <div className="admin-actions">
                <button type="button" onClick={() => void move(item, -1)} title="Yukarı">
                  ↑
                </button>
                <button type="button" onClick={() => void move(item, 1)} title="Aşağı">
                  ↓
                </button>
                <button
                  type="button"
                  title="Ekranda döndür (0→90→180→270)"
                  onClick={() =>
                    void patchItem(item, {
                      rotation: nextRotation(item.rotation),
                    })
                  }
                >
                  ↻ {normalizeRotation(item.rotation)}°
                </button>
                <button
                  type="button"
                  onClick={() => void patchItem(item, { enabled: !item.enabled })}
                >
                  {item.enabled ? "Açık" : "Kapalı"}
                </button>
                <button type="button" className="danger" onClick={() => void remove(item)}>
                  Sil
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

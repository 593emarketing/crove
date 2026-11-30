"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { SCREENS, type ScreenId } from "@/lib/screens";
import {
  normalizeRotation,
  type Playlist,
  type PlaylistItem,
  type Rotation,
} from "@/lib/types";

const ROTATIONS: Rotation[] = [0, 90, 180, 270];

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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [host, setHost] = useState("SUNUCU_IP");

  const active = SCREENS.find((screen) => screen.id === screenId) || SCREENS[0];
  const items = useMemo(
    () => [...(playlist?.items || [])].sort((a, b) => a.order - b.order),
    [playlist],
  );
  const selected =
    items.find((item) => item.id === selectedId) || items.find((item) => item.enabled) || items[0];
  const rotation = normalizeRotation(selected?.rotation);
  const tvUrl = `http://${host}:${active.port}/display`;
  const adminUrl = `http://${host}:${active.port}/admin`;

  useEffect(() => {
    setHost(window.location.hostname || "SUNUCU_IP");
  }, []);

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
    const data = (await res.json()) as Playlist;
    setPlaylist(data);
    setSelectedId((current) => {
      if (current && data.items.some((item) => item.id === current)) return current;
      return data.items[0]?.id ?? null;
    });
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
      const created = (await res.json()) as PlaylistItem;
      setMessage(`${file.name} yüklendi`);
      await loadPlaylist();
      setSelectedId(created.id);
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
    return <p className="admin-muted admin-loading">Kontrol ediliyor…</p>;
  }

  if (!authed) {
    return (
      <form className="admin-login" onSubmit={(e) => void login(e)}>
        <h1>Crove Admin</h1>
        <p>Menü TV yönetimi</p>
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

  return (
    <div className="admin-shell admin-shell-wide">
      <header className="admin-header">
        <div>
          <h1>Crove Admin</h1>
          <p>
            {active.label} · port {active.port} — TV’de yalnızca menü videosu görünür
          </p>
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
              setSelectedId(null);
            }}
          >
            {screen.label}
            <small>:{screen.port}</small>
          </button>
        ))}
      </div>

      <div className="admin-grid">
        <section className="admin-card preview-card">
          <div className="preview-head">
            <h2>Canlı önizleme</h2>
            <span>{rotation}°</span>
          </div>
          <div className="tv-frame">
            <div className="tv-screen">
              {selected ? (
                <div
                  className="preview-stage"
                  style={{ transform: `rotate(${rotation}deg)` }}
                >
                  <video
                    key={selected.id}
                    className="preview-video"
                    src={`/api/media/${selected.id}`}
                    muted
                    playsInline
                    autoPlay
                    loop
                    controls={false}
                  />
                </div>
              ) : (
                <p className="preview-empty">Video yok</p>
              )}
            </div>
          </div>
          {selected && (
            <div className="rotate-bar">
              <p>Döndür</p>
              <div className="rotate-options">
                {ROTATIONS.map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    className={rotation === deg ? "active" : ""}
                    onClick={() => void patchItem(selected, { rotation: deg })}
                  >
                    {deg}°
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="link-row">
            <a href={tvUrl} target="_blank" rel="noreferrer">
              TV ekranını aç
            </a>
            <code>{tvUrl}</code>
          </div>
        </section>

        <div className="admin-stack">
          <section className="admin-card">
            <h2>Video yükle</h2>
            <p className="admin-muted">
              mp4 / webm / mov. Yatay çekildiyse önizlemede 90° veya 270° seçin.
            </p>
            <label className={`upload-btn ${uploading ? "busy" : ""}`}>
              {uploading ? "Yükleniyor…" : "Dosya seç / sürükle"}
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
              Playlist <em>{items.length}</em>
            </h2>
            {!items.length && <p className="admin-muted">Bu ekranda henüz video yok.</p>}
            <ul className="admin-list">
              {items.map((item, index) => {
                const deg = normalizeRotation(item.rotation);
                const isActive = selected?.id === item.id;
                return (
                  <li key={item.id} className={isActive ? "selected" : ""}>
                    <button
                      type="button"
                      className="item-select"
                      onClick={() => setSelectedId(item.id)}
                    >
                      <strong>
                        {index + 1}. {item.originalName}
                      </strong>
                      <span>
                        {formatSize(item.size)} · {deg}° · {item.enabled ? "yayında" : "kapalı"}
                      </span>
                    </button>
                    <div className="admin-actions">
                      <button type="button" onClick={() => void move(item, -1)} title="Yukarı">
                        ↑
                      </button>
                      <button type="button" onClick={() => void move(item, 1)} title="Aşağı">
                        ↓
                      </button>
                      <button
                        type="button"
                        className={item.enabled ? "ok" : ""}
                        onClick={() => void patchItem(item, { enabled: !item.enabled })}
                      >
                        {item.enabled ? "Açık" : "Kapalı"}
                      </button>
                      <button type="button" className="danger" onClick={() => void remove(item)}>
                        Sil
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <p className="admin-foot">
            Admin: <code>{adminUrl}</code>
          </p>
        </div>
      </div>
    </div>
  );
}

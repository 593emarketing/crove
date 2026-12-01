"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { SCREENS, type ScreenId } from "@/lib/screens";
import {
  normalizeMountRotation,
  normalizeRotation,
  type Playlist,
  type PlaylistItem,
  type Rotation,
} from "@/lib/types";

const ROTATIONS: Rotation[] = [0, 90, 180, 270];

const MOUNT_OPTIONS: Array<{ value: Rotation; label: string; hint: string }> = [
  { value: 0, label: "0°", hint: "Video dosyası doğruysa" },
  { value: 180, label: "180°", hint: "Ters ekran" },
  { value: 90, label: "90°", hint: "Dikey TV" },
  { value: 270, label: "270°", hint: "Dikey TV diğer yön" },
];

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
  const [duplicateNames, setDuplicateNames] = useState<string[]>([]);

  const active = SCREENS.find((screen) => screen.id === screenId) || SCREENS[0];
  const items = useMemo(
    () => [...(playlist?.items || [])].sort((a, b) => a.order - b.order),
    [playlist],
  );
  const selected =
    items.find((item) => item.id === selectedId) || items.find((item) => item.enabled) || items[0];
  const itemRotation = normalizeRotation(selected?.rotation);
  const mountRotation = normalizeMountRotation(playlist?.mountRotation);
  const tvUrl = `http://${host}:${active.port}`;
  const adminUrl = `http://${host}:3010/admin`;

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

    // Warn if the other TV already plays a file with the same name.
    const otherId = screenId === "1" ? "2" : "1";
    try {
      const otherRes = await fetch(`/api/playlist?all=1&screen=${otherId}`, {
        cache: "no-store",
      });
      if (otherRes.ok) {
        const other = (await otherRes.json()) as Playlist;
        const otherNames = new Set(
          (other.items || []).map((item) => item.originalName.trim().toLowerCase()),
        );
        const dupes = (data.items || [])
          .map((item) => item.originalName)
          .filter((name) => otherNames.has(name.trim().toLowerCase()));
        setDuplicateNames([...new Set(dupes)]);
      }
    } catch {
      setDuplicateNames([]);
    }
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

  const patchPlaylist = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/playlist", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ screen: screenId, ...body }),
    });
    if (res.ok) setPlaylist((await res.json()) as Playlist);
  };

  const patchItem = async (item: PlaylistItem, patch: Partial<PlaylistItem>) => {
    await patchPlaylist({ items: [{ id: item.id, ...patch }] });
  };

  const setMount = async (value: Rotation) => {
    await patchPlaylist({ mountRotation: value });
    setMessage(`Ekran yönü ${value}° olarak ayarlandı`);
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
    await patchPlaylist({
      items: swapped.map((entry, order) => ({ id: entry.id, order })),
    });
  };

  const remove = async (item: PlaylistItem) => {
    if (!confirm(`${item.originalName} silinsin mi?`)) return;
    const res = await fetch(`/api/videos?id=${item.id}&screen=${screenId}`, {
      method: "DELETE",
    });
    if (res.ok) await loadPlaylist();
  };

  const remoteReload = async (target: ScreenId | "all") => {
    const res = await fetch("/api/kiosk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ screen: target }),
    });
    if (!res.ok) {
      setMessage("Uzaktan yenileme başarısız");
      return;
    }
    setMessage(
      target === "all"
        ? "TV1 + TV2 yenileme sinyali gönderildi (~8 sn)"
        : `TV${target} yenileme sinyali gönderildi (~8 sn)`,
    );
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
            {active.label} · port {active.port} — dikey monte TV için ekranı 90°/270° çevirin
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="button" onClick={() => void remoteReload(screenId)}>
            Bu TV’yi yenile
          </button>
          <button type="button" className="ghost" onClick={() => void remoteReload("all")}>
            Tüm TV’leri yenile
          </button>
          <button type="button" className="ghost" onClick={() => void logout()}>
            Çıkış
          </button>
        </div>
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

      {duplicateNames.length > 0 && (
        <section className="admin-card" style={{ borderColor: "var(--danger)" }}>
          <h2>Aynı içerik uyarısı</h2>
          <p className="admin-muted">
            Bu dosya(lar) diğer TV’de de var. İki ekranda aynı anda aynı görüntü
            olmaması için farklı menü videosu kullanın:
          </p>
          <p className="admin-message">{duplicateNames.join(", ")}</p>
        </section>
      )}

      <section className="admin-card mount-card">
        <h2>TV montaj yönü</h2>
        <p className="admin-muted">
          Televizyon dikey asılı ama sistem yatay kalıyorsa buradan tüm ekranı çevirin. Menüler
          ayaktaki kişiye dik görünsün.
        </p>
        <div className="mount-options">
          {MOUNT_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={mountRotation === option.value ? "active" : ""}
              onClick={() => void setMount(option.value)}
            >
              <strong>{option.label}</strong>
              <span>{option.hint}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="admin-grid">
        <section className="admin-card preview-card">
          <div className="preview-head">
            <h2>Canlı önizleme</h2>
            <span>
              montaj {mountRotation}° · video {itemRotation}°
            </span>
          </div>
          <div className="tv-frame">
            <div className="tv-screen">
              {selected ? (
                <video
                  key={`${selected.id}-${itemRotation}`}
                  className="preview-video"
                  style={
                    itemRotation
                      ? { transform: `rotate(${itemRotation}deg)` }
                      : undefined
                  }
                  src={`/api/media/${selected.id}`}
                  muted
                  playsInline
                  autoPlay
                  loop
                  controls={false}
                />
              ) : (
                <p className="preview-empty">Video yok</p>
              )}
            </div>
          </div>
          {selected && (
            <div className="rotate-bar">
              <p>Video ince ayar (gerekirse)</p>
              <div className="rotate-options">
                {ROTATIONS.map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    className={itemRotation === deg ? "active" : ""}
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
              mp4 / webm / mov · yükleme otomatik 180° çevrilir (TV montajı)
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
                        {formatSize(item.size)} · video {deg}° ·{" "}
                        {item.enabled ? "yayında" : "kapalı"}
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

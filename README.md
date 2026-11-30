# Crove — Dikey TV Video Menü

Dokploy üzerinde IP ile açılan, playlist’teki videoları sürekli döndüren menü ekranı.

## Adresler

| Sayfa | URL |
|-------|-----|
| TV ekranı | `http://SUNUCU_IP:3000/display` |
| Admin | `http://SUNUCU_IP:3000/admin` |

Varsayılan admin şifresi: `crove-admin` (`ADMIN_PASSWORD` ile değiştirin).

## Yerel geliştirme

```bash
cp .env.example .env
npm install
npm run dev
```

## Dokploy (Docker)

1. Bu repo’yu Dokploy’a bağlayın (Dockerfile veya `docker-compose.yml`).
2. Port: `3000` — şimdilik domain olmadan IP ile erişin.
3. Environment: `ADMIN_PASSWORD=guclu-sifre`
4. Volume: `/app/data` kalıcı olsun (videolar kaybolmasın).

```bash
docker compose up -d --build
```

## TV kurulumu

1. Televizyonu dikey (portrait) monte edin.
2. Tarayıcıyı açın → `http://IP:3000/display`
3. Tam ekran / kiosk modu.
4. Uyku ve ekran koruyucuyu kapatın.
5. İlk açılışta ses için bir kez dokunun (tarayıcı kısıtı).

## Notlar

- Desteklenen formatlar: mp4, webm, mov
- Dikey ekran için portrait (9:16) video önerilir; landscape videolar siyah şeritli gösterilir
- Playlist her 60 saniyede bir yenilenir; admin’den eklenen videolar kısa sürede ekrana düşer

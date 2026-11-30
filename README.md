# Crove — Dikey TV Video Menü

Dokploy üzerinde IP:port ile iki ayrı TV ekranı. Domain sonra eklenebilir.

## Adresler (sunucu IP)

| Ekran | URL |
|-------|-----|
| TV 1 | `http://IP:3010/display` |
| TV 2 | `http://IP:3011/display` |
| Admin | `http://IP:3010/admin` (veya `:3011/admin`) |

Admin’de **TV 1 · :3010** / **TV 2 · :3011** sekmeleriyle ayrı video yüklenir.

Varsayılan şifre: `crove-admin` (`ADMIN_PASSWORD`).

## Neden 3010 / 3011?

Dokploy paneli genelde `:3000` kullanır. Crove bu yüzden `3010` ve `3011` publish eder.

## Yerel geliştirme

```bash
cp .env.example .env
npm install
SCREEN_ID=1 npm run dev
```

## Dokploy

1. Compose: `docker-compose.yml`
2. Environment: `ADMIN_PASSWORD=...`
3. Deploy
4. TV’lerde ilgili IP:port `/display` açın

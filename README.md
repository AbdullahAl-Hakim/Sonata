# Personal Music App (Web + Android APK)

Monorepo aplikasi musik pribadi berbasis **TypeScript** (Web & Android) dengan backend **Python FastAPI + `ytmusicapi` + `yt-dlp`**.

## Struktur Project

```text
music-app/
├── packages/shared/   # TypeScript types & MusicApiClient (dipakai Web & Android)
├── services/api/      # Backend Python (FastAPI + ytmusicapi + yt-dlp)
├── apps/web/          # Web Player (Vite + React + TypeScript)
└── apps/mobile/       # Android App (Expo + React Native + TypeScript)
```

---

## 1. Jalankan Backend (`services/api`)

```bash
cd services/api
.venv/bin/uvicorn main:app --host 0.0.0.0 --port 8787 --reload
```

Backend akan aktif di `http://localhost:8787` (dan bisa diakses dari HP di jaringan Wi-Fi yang sama lewat `http://<IP-PC-KAMU>:8787`).

---

## 2. Jalankan Web Player (`apps/web`)

```bash
npm run dev:web
```

Buka `http://localhost:5179`.  
Jika backend berada di URL lain, buat file `apps/web/.env`:
```env
VITE_API_URL=http://localhost:8787
```

---

## 3. Jalankan & Build APK Android (`apps/mobile`)

### Mode Development (Expo Go / Emulator)
```bash
npm run dev:mobile
```
- Di **Android Emulator**, URL default `http://10.0.2.2:8787` langsung terhubung ke backend di PC.
- Di **HP Android fisik**, masukkan IP LAN PC kamu (contoh `http://192.168.1.10:8787`) pada kolom URL Backend di bagian atas aplikasi.

### Build File `.apk` (EAS Build)
```bash
cd apps/mobile
npx eas login
npx eas build --platform android --profile preview
```
Setelah selesai, EAS akan memberikan link download file **`.apk`** yang bisa langsung di-install di HP Android kamu.

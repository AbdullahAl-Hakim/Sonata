# Sonata — Personal Music Player (Android APK)

> **Catatan Penggunaan Pribadi (Personal Use Only)**  
> Aplikasi ini dibuat dan digunakan **khusus untuk keperluan pribadi**, bukan untuk distribusi publik maupun tujuan komersial. Seluruh hak cipta konten audio, lirik, dan metadata tetap dimiliki oleh masing-masing pemilik aslinya.

**Sonata** adalah aplikasi pemutar musik pribadi untuk Android (`.apk`) yang dibangun menggunakan **Expo / React Native + TypeScript** dalam struktur monorepo bersama Web Player dan layanan API pendukung.

---

## Fitur Utama

- **Pemutaran Musik & Latar Belakang** — Mendukung pemutaran di background dengan kontrol notifikasi media (`react-native-track-player`), Mini Player dengan tombol Play/Pause & Next, serta layar Now Playing penuh.
- **Pencarian & Eksplorasi** — Cari lagu, album, dan artis lengkap dengan riwayat pencarian, halaman detail album & artis, serta rekomendasi beranda dengan *pull-to-refresh*.
- **Unduhan Offline** — Simpan lagu ke penyimpanan lokal HP agar dapat diputar kapan saja tanpa koneksi internet, lengkap dengan tombol Putar/Acak dan filter pencarian cepat.
- **Koleksi & Playlist Pribadi** — Kelola Lagu Favorit, Artis Favorit, dan Playlist Pribadi (buat, ganti nama, hapus, unduh seluruh playlist, filter lagu, dan tombol Shuffle langsung).
- **Kontrol Pemutaran Lanjutan** — Mode Shuffle, Smart Shuffle, Auto-Radio, Repeat (`Off` / `Semua` / `1 Lagu`), tampilan Lirik, Antrean (*Queue*), dan Sleep Timer.
- **Personalisasi & Asisten AI** — Pilihan tema warna, mode tampilan teks (Romaji / Asli), serta AI Music Assistant berbasis Gemini (menggunakan API key pribadi).

---

## Struktur Project

```text
Sonata/
├── apps/mobile/       # Aplikasi Android utama (Expo + React Native + TypeScript)
├── apps/web/          # Web Player (Vite + React + TypeScript)
├── packages/shared/   # Shared TypeScript types & API client
└── services/api/      # Layanan backend opsional (FastAPI + ytmusicapi + yt-dlp)
```

---

## Build APK Android (Lokal)

Pastikan **Java 17** dan **Android SDK** sudah terpasang di komputer:

```bash
cd apps/mobile/android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Hasil build APK tersedia di:
```text
apps/mobile/android/app/build/outputs/apk/release/app-release.apk
```

---

## Mode Development

### Mobile (`apps/mobile`)
```bash
npm run dev:mobile
```

### Web Player (`apps/web`)
```bash
npm run dev:web
```

### Backend Opsional (`services/api`)
```bash
cd services/api
.venv/bin/uvicorn main:app --host 0.0.0.0 --port 8787 --reload
```

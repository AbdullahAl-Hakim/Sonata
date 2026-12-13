# Sonata — Personal Music Player (Android APK)

> **Catatan Penggunaan Pribadi (Personal Use Only)**  
> Aplikasi ini dibuat dan digunakan **khusus untuk keperluan pribadi**, bukan untuk distribusi publik maupun tujuan komersial. Seluruh hak cipta konten audio, lirik, dan metadata tetap dimiliki oleh masing-masing pemilik aslinya.

**Sonata** adalah aplikasi pemutar musik pribadi untuk Android (`.apk`) yang dibangun menggunakan **Expo / React Native + TypeScript** dalam struktur monorepo bersama Web Player dan layanan API pendukung.

---

## Download APK (Android arm64)

Unduh versi terbaru langsung dari halaman **GitHub Releases**:

👉 **[Download Sonata Latest APK](https://github.com/AbdullahAl-Hakim/Sonata/releases/latest)**

---

## Preview Aplikasi (Android)

| Beranda & Mini Player | Koleksi & Playlist Pribadi | Now Playing / Preview |
| :---: | :---: | :---: |
| <img src="docs/screenshots/home.jpg" alt="Sonata Beranda" width="240" /> | <img src="docs/screenshots/library.jpg" alt="Sonata Koleksi" width="240" /> | <img src="https://github.com/user-attachments/assets/945f4577-7868-42bc-92a2-cf9933a028ac" alt="Sonata Preview" width="240" /> |


---

## Fitur Utama

- **Pemutaran Musik & Latar Belakang** — Mendukung pemutaran di background dengan kontrol notifikasi media (`react-native-track-player`), Mini Player dengan tombol Play/Pause & Next, layar Now Playing penuh, serta **simpan otomatis lagu & posisi terakhir** saat aplikasi ditutup.
- **Pencarian Langsung (Live Search) & Eksplorasi** — Hasil lagu, album, dan artis muncul otomatis saat mengetik lengkap dengan riwayat pencarian, halaman detail album & artis, serta rekomendasi beranda dengan *pull-to-refresh*.
- **Unduhan Offline** — Simpan lagu ke penyimpanan lokal HP agar dapat diputar kapan saja tanpa koneksi internet, lengkap dengan tombol Putar/Acak dan filter pencarian cepat.
- **Koleksi & Playlist Pribadi** — Kelola Lagu Favorit, Artis Favorit, dan Playlist Pribadi (buat, ganti nama, hapus, unduh seluruh playlist, filter lagu, dan tombol Shuffle langsung).
- **Kontrol Pemutaran Lanjutan** — Mode Shuffle, Smart Shuffle, Auto-Radio, Repeat (`Off` / `Semua` / `1 Lagu`), tampilan Lirik, Antrean (*Queue*), dan Sleep Timer.
- **Personalisasi & Sonata AI Lokal** — Pilihan tema warna, mode tampilan teks (Romaji / Indonesia / Asli), serta **Sonata AI Lokal** berbasis OCR on-device (Latin & Jepang) untuk membaca screenshot playlist + rekomendasi langsung dari YouTube Music tanpa API key.

---

## Struktur Project

```text
Sonata/
├── apps/mobile/       # Aplikasi Android utama (Expo + React Native + TypeScript)
├── apps/web/          # Web Player (Vite + React + TypeScript)
├── docs/screenshots/  # Preview screenshot aplikasi Android
├── packages/shared/   # Shared TypeScript types & API client
├── scripts/           # Skrip otomatisasi release APK ke GitHub Releases
└── services/api/      # Layanan backend opsional (FastAPI + ytmusicapi + yt-dlp)
```

---

## Build & Release APK Android (Lokal)

Pastikan **Java 17** dan **Android SDK** sudah terpasang di komputer:

```bash
cd apps/mobile/android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Hasil build APK tersedia di:
```text
apps/mobile/android/app/build/outputs/apk/release/app-release.apk
```

Untuk build sekaligus publish ke **GitHub Releases** via `gh`:
```bash
npm run release:apk -- 0.4.1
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

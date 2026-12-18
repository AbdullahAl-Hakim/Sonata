# Sonata — Personal Music Player (Android & Desktop)

> **Catatan Penggunaan Pribadi (Personal Use Only)**  
> Aplikasi ini dibuat dan digunakan **khusus untuk keperluan pribadi**, bukan untuk distribusi publik maupun tujuan komersial. Seluruh hak cipta konten audio, lirik, dan metadata tetap dimiliki oleh masing-masing pemilik aslinya.

**Sonata** adalah aplikasi pemutar musik pribadi lintas platform untuk **Android (`.apk`)** dan **Desktop Linux/Windows (Rust + Tauri v2)** yang berjalan **100% mandiri** tanpa server eksternal, lengkap dengan **Sonata Connect** untuk remote control & sinkronisasi 1 akun antar perangkat di jaringan Wi-Fi lokal.

---

## Download Sonata (v0.5.2)

Unduh langsung sesuai perangkatmu atau lihat semua versi di **[GitHub Releases](https://github.com/AbdullahAl-Hakim/Sonata/releases/latest)**:

| Platform | Format | Direct Download |
| :--- | :--- | :--- |
| **Android** (`arm64-v8a`) | `.apk` | [Download Sonata-v0.5.2-arm64.apk](https://github.com/AbdullahAl-Hakim/Sonata/releases/download/v0.5.2/Sonata-v0.5.2-arm64.apk) |
| **Linux Desktop** (Universal) | `.AppImage` | [Download Sonata_0.5.2_amd64.AppImage](https://github.com/AbdullahAl-Hakim/Sonata/releases/download/v0.5.2/Sonata_0.5.2_amd64.AppImage) |
| **Linux Desktop** (Debian / Ubuntu) | `.deb` | [Download Sonata_0.5.2_amd64.deb](https://github.com/AbdullahAl-Hakim/Sonata/releases/download/v0.5.2/Sonata_0.5.2_amd64.deb) |
| **Windows Desktop** (Installer) | `.exe` | [Download Sonata_0.5.2_x64-setup.exe](https://github.com/AbdullahAl-Hakim/Sonata/releases/download/v0.5.2/Sonata_0.5.2_x64-setup.exe) |
| **Windows Desktop** (MSI) | `.msi` | [Download Sonata_0.5.2_x64_en-US.msi](https://github.com/AbdullahAl-Hakim/Sonata/releases/download/v0.5.2/Sonata_0.5.2_x64_en-US.msi) |

---

## Preview Aplikasi

### Desktop (Linux / Windows — Rust + Tauri v2)

<img src="docs/screenshots/desktop.png" alt="Sonata Desktop Preview" width="100%" />

### Android (APK)

| Beranda & Mini Player | Koleksi & Playlist Pribadi | Sonata Connect (Remote & Sync) | Sonata AI Lokal |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/home.jpg" alt="Sonata Beranda" width="210" /> | <img src="docs/screenshots/library.jpg" alt="Sonata Koleksi" width="210" /> | <img src="docs/screenshots/connect.jpg" alt="Sonata Connect" width="210" /> | <img src="docs/screenshots/ai.jpg" alt="Sonata AI Lokal" width="210" /> |

---

## Fitur Utama

- **Sonata Desktop (Rust + Tauri v2 Standalone)** — Binary ringan (~7 MB) dengan backend Rust bawaan (YouTube Music InnerTube + Parallel 512 KB Range Cache Proxy), System Tray, Single Instance, Window State Persistence, dan dukungan widget media OS (Linux MPRIS / MediaSession).
- **Sonata Connect (Remote Control + Handoff + Sync 1 Akun)** — Sambungkan HP dan Laptop di Wi-Fi yang sama lewat **Scan QR Code** sekali di awal (auto-reconnect otomatis seterusnya):
  - Kontrol pemutaran Laptop langsung dari Mini Player, layar Now Playing, & notifikasi media Android.
  - **Handoff Playback:** pindahkan pemutaran HP ↔ Laptop di detik yang sama.
  - **Auto-Sync 1 Akun:** sinkronisasi dua arah otomatis untuk *Lagu Favorit*, *Playlist Pribadi*, *Artis Favorit*, *Album Tersimpan*, *Riwayat Putar*, dan *Play Stats*.
- **Pemutaran Musik & Latar Belakang** — Mendukung pemutaran di background dengan kontrol notifikasi media (`react-native-track-player`), Mini Player, layar Now Playing penuh, serta **simpan otomatis lagu & posisi terakhir** saat aplikasi ditutup.
- **Pencarian Langsung (Live Search) & Eksplorasi** — Hasil lagu, album, dan artis muncul otomatis saat mengetik lengkap dengan riwayat pencarian, halaman detail album & artis, serta rekomendasi beranda.
- **Unduhan Offline (Android & Desktop)** — Simpan lagu ke penyimpanan lokal agar dapat diputar kapan saja tanpa koneksi internet, lengkap dengan tombol Putar/Acak, unduh seluruh playlist, dan filter pencarian cepat.
- **Koleksi & Playlist Pribadi** — Kelola Lagu Favorit, Artis Favorit, Album Tersimpan, dan Playlist Pribadi (buat, ganti nama, hapus, unduh seluruh playlist, filter lagu, dan Shuffle langsung).
- **Kontrol Pemutaran Lanjutan** — Mode Shuffle, Smart Shuffle, Auto-Radio, Repeat (`Off` / `Semua` / `1 Lagu`), tampilan Lirik, Antrean (*Queue*), dan Sleep Timer.
- **Personalisasi & Sonata AI** — 6 tema warna (termasuk *Paper Light*), mode tampilan teks (`Romaji` / `Indonesia` / `Asli`), serta **Sonata AI** (OCR on-device di Android & impor teks/mood playlist di Desktop).

---

## Struktur Project

```text
Sonata/
├── apps/desktop/        # Aplikasi Desktop native (Rust + Tauri v2 + WebSocket Connect Hub)
├── apps/mobile/         # Aplikasi Android utama (Expo + React Native + TypeScript)
├── apps/web/            # Frontend Web & UI Desktop (Vite + React + TypeScript)
├── docs/screenshots/    # Preview screenshot aplikasi
├── packages/shared/     # Shared TypeScript types, API client, & protokol Sonata Connect
├── scripts/             # Skrip install Desktop Linux & release APK
├── services/api/        # Layanan backend opsional untuk mode browser murni (FastAPI)
└── .github/workflows/   # CI auto-build Android APK & Desktop (Linux/Windows)
```

---

## Build & Install Desktop (Linux / Arch Linux)

Pastikan Rust (`cargo`) dan dependency Tauri v2 sudah terpasang (di Arch Linux: `webkit2gtk-4.1`, `libayatana-appindicator`, `gst-plugins-base`, `gst-plugins-good`, `gst-plugins-bad`, `gst-libav`):

```bash
# Build & install langsung ke app launcher (~/.local/bin/sonata + .desktop)
npm run install:desktop -- --rebuild
```

Mode development Desktop (hot-reload):
```bash
npm run dev:desktop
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
npm run release:apk -- 0.5.2
```

# Bookera

<p align="center">
  <img src="public/logo.png" width="128" height="128" alt="Bookera Logo" style="border-radius: 24px;" />
</p>

**Bookera** is a fast, offline Android reader for books, light novels, and web serials. No accounts, no ads, no cloud sync required — all your books and bookmarks stay privately on your device.

[![Download Latest APK](https://img.shields.io/badge/Download-Latest_APK-2196f3?style=for-the-badge&logo=android&logoColor=white)](https://github.com/zalevskyvova/Bookera/releases/latest)
[![Platform: Android](https://img.shields.io/badge/Android-7.0+-161B22?style=for-the-badge)](https://github.com/zalevskyvova/Bookera/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-161B22?style=for-the-badge)](LICENSE)

---

## Download and Install

1. Open the [Latest Release](https://github.com/zalevskyvova/Bookera/releases/latest) page on your phone.
2. Download **`Bookera.apk`** and tap it to install (allow installation from your browser or file manager if Android asks).
3. To stay up to date later, open **Settings -> App Updates -> Check for updates** right inside Bookera to download the newest APK from GitHub.

---

## Screenshots

| Library | Reading View | Reader Controls |
| :---: | :---: | :---: |
| <img src="Screenshots/01_library_view.png" width="240" alt="Library View" /> | <img src="Screenshots/02_reader_view.png" width="240" alt="Reading View" /> | <img src="Screenshots/03_reader_menus.png" width="240" alt="Reader Controls" /> |

| Table of Contents | Reader Settings | Bookmarks |
| :---: | :---: | :---: |
| <img src="Screenshots/04_table_of_contents.png" width="240" alt="Table of Contents" /> | <img src="Screenshots/05_reader_settings.png" width="240" alt="Reader Settings" /> | <img src="Screenshots/06_bookmarks_drawer.png" width="240" alt="Bookmarks" /> |

---

## Key Features

### Read Your Files Anywhere
- **Supported formats:** `FB2`, `.fb2.zip`, `EPUB`, `TXT`, and `PDF` (fully offline).
- **Smart encoding detection:** automatically reads UTF-8 and Windows-1251 files without garbled Cyrillic text.
- **Open directly from other apps:** tap a book file in Telegram or your file manager and choose **Open with Bookera** (files up to 16 MB; larger books up to 200+ MB import directly from the Library screen without freezing the app).
- **Handles huge books:** background import worker, per-chapter lazy loading, and isolated image storage keep memory low even on 190 MB novels with hundreds of illustrations.

### Comfortable Reading Experience
- **Themes and custom colors:** 6 presets (White, Light Gray, Sepia, Parchment, Slate, AMOLED Black) plus custom background and text color pickers.
- **11 bundled offline fonts:** ready out of the box with adjustable font size (12–32 px), font weight, line height, paragraph spacing, text width, side margins, and alignment.
- **One-handed controls:**
  - Optional **volume-button page turning** (enable in Settings, with direction inversion).
  - **Keep Screen On** mode so the display does not dim while reading.
  - Toggle toolbars by tapping or scrolling, with native Android Back button support.
- **Illustration viewer:** tap any image in a chapter for fullscreen pinch-to-zoom (up to 500%), double-tap zoom, and smooth panning.

### Navigation, Search, and Privacy
- **Fast Table of Contents:** virtualized chapter list that opens smoothly even for 3,000+ chapter serials, with chapter search and current-chapter jump.
- **Full-text book search:** search any word or phrase across the entire book and jump straight to the matching paragraph.
- **Bookmarks and auto-save:** double-tap any paragraph (or tap the bookmark icon) to save your spot; reading progress saves automatically when switching chapters, exiting, or minimizing the app.
- **Multilingual interface:** Ukrainian, English, and Russian.
- **100% private and offline:** zero trackers, zero ads, and no internet connection needed for reading (internet is only used if you manually check for GitHub updates).

---

## For Developers

Built with React 19, TypeScript, Vite, Tailwind CSS, IndexedDB (`idb`), Capacitor 7, and a lightweight Kotlin Android plugin.

```bash
git clone https://github.com/zalevskyvova/Bookera.git
cd Bookera
npm install
npm run dev      # Local web preview at http://localhost:3000
npm test         # Run unit and regression tests (Vitest)
npm run build    # Type-check and production build
npm run sync     # Build web assets and sync to Android project
npm run build:apk # Build Bookera.apk locally (requires JDK 21 & Android SDK)
```

Every push to `main` automatically runs tests, builds `Bookera.apk`, and publishes a new GitHub Release via [.github/workflows/release-apk.yml](.github/workflows/release-apk.yml).

---

## License

MIT License — see [LICENSE](LICENSE). Created by [zalevskyvova](https://github.com/zalevskyvova).

# Vasool Book Mobile Ledger & Cloud Backup

Offline-first **React Native (Expo)** mobile app for weekly lending & collections with **on-device SQLite**, full **English & Tamil (தமிழ்)** bilingual UI & UTF-8 data storage, **Biometric + PIN** lock, and a **Node.js + MongoDB** cloud backup server.

## Key Features
- **Smart Loan Defaults + Manual Override:** Default `₹10,000` request → `₹500` upfront cut (`₹9,500` given) → `₹1,250/week × 10 weeks = ₹12,500` total return (`₹3,000` profit). Every value can be overridden per loan or in Settings.
- **Pay-As-They-Wish & Extended Weeks:** Fixed total payable (`₹12,500`) with zero late penalties even if a borrower takes 15+ weeks. Record partial payments (e.g., `₹1,000` now, final `₹250` on Week 11) or log `₹0` skipped visits.
- **Top-Up / Refinance Net-Off:** Optionally settle existing active loan(s) when issuing a new loan (e.g., `₹9,500` disbursable − `₹4,000` pending = **`₹5,500`** cash handed over) or keep multiple separate active loans.
- **English & Tamil (`தமிழ்`):** Instant language switch in Settings; store and search borrower names, areas, and notes in Tamil or English.
- **Biometric & 4-Digit PIN Lock:** Fingerprint / Face Unlock via `expo-local-authentication` with 4-digit PIN fallback.
- **MongoDB Cloud Backup & Restore:** One-tap snapshot backup, snapshot history, and restore from MongoDB Atlas or local MongoDB.

---

## 1. Setup MongoDB Backup Server (`server/`)

```bash
cd server
npm install
cp .env.example .env
# Edit .env and set MONGODB_URI (e.g. MongoDB Atlas connection string)
npm start
```

Run server tests:
```bash
cd server
npm test
```

## 2. Setup Mobile App (`mobile/`)

```bash
cd mobile
npm install
npx expo start
```

- Scan the QR code with **Expo Go** on Android/iOS, or run `npx expo run:android` / EAS Build to generate an installable `.apk`.
- In **Settings → Cloud Backup & Restore (MongoDB)**, set **Backup Server URL** to your PC's Wi-Fi IP (e.g. `http://192.168.1.10:4000`) or your hosted server URL and tap **Test Server**.

Run mobile math & i18n tests and TypeScript check:
```bash
cd mobile
npm test
npm run typecheck
```

## 3. Build Android `.apk` (`mobile/`)

### Option A: EAS Cloud Build (Recommended — No Android Studio Needed)

1. Install EAS CLI, log in, and initialize build config:
   ```powershell
   cd mobile
   npm install -g eas-cli
   eas login
   eas build:configure
   ```
2. In `mobile/eas.json`, configure the `preview` profile to output an `.apk` instead of `.aab`:
   ```json
   {
     "build": {
       "preview": {
         "distribution": "internal",
         "android": {
           "buildType": "apk"
         }
       }
     }
   }
   ```
3. Run the cloud build and download the generated `.apk` from the link printed in the terminal:
   ```powershell
   eas build -p android --profile preview
   ```

### Option B: Local Build on Your PC (Requires Android Studio / SDK & JDK 17)

```powershell
cd mobile
npx expo prebuild --platform android
cd android
.\gradlew.bat assembleRelease
```

The generated `.apk` will be at `mobile/android/app/build/outputs/apk/release/Vasool-Book-release.apk`.

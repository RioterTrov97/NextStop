# NextStop

Mobile-first progressive web app for live Sydney public transport: save trips (for example Lidcombe to Wynyard), see delays, alerts, carriage loads on trains and metro, station departure boards and a live map.

Stack: React 19, TypeScript, Chakra UI v3, TanStack Query, React Router, Vite, vite-plugin-pwa, and a Cloudflare Worker API proxy.

## Why a proxy

The Transport for NSW (TfNSW) API does not allow browser requests (no CORS) and the API key must stay secret. The Worker in `worker/` adds the key, caches responses and decodes the GTFS-realtime vehicle feeds into JSON. The browser only calls `/api/*` on its own origin; native (Capacitor) builds call the deployed Worker cross-origin.

## Setup

1. Install Node.js 20 or later.
2. Install dependencies: `npm install`
3. Create an API key at the [TfNSW Open Data Hub](https://opendata.transport.nsw.gov.au/) (profile, API Tokens). The application needs access to the **Trip Planner APIs** and the **Public Transport - Realtime Vehicle Positions** datasets.
4. Create `.dev.vars` from the example and add your key:

   ```sh
   cp .dev.vars.example .dev.vars
   ```

## Development

```sh
npm run dev
```

This starts Vite and runs the Worker proxy locally in the same process via `@cloudflare/vite-plugin`, so `/api/*` works with no separate proxy server. The key is read from `.dev.vars`; restart the dev server after changing it. Open the printed URL, ideally in a phone-sized viewport.

If you see "Server is missing TFNSW_API_KEY", `.dev.vars` is missing. If you see "Upstream rejected the API key", the key is wrong or lacks access to the datasets above.

| Command               | Purpose                                             |
| --------------------- | --------------------------------------------------- |
| `npm run dev`         | App and proxy with hot reload                       |
| `npm test`            | Unit tests (Vitest)                                 |
| `npm run typecheck`   | Type-check app, worker and config                   |
| `npm run build`       | Production build (app, Worker, service worker)      |
| `npm run preview`     | Serve the production build locally with the Worker  |
| `npm run icons`       | Regenerate PWA icons from `public/logo.svg`         |
| `npm run cap:sync`    | Build, then copy the web build into native projects |
| `npm run cap:android` | Open the Android project in Android Studio          |
| `npm run cap:ios`     | Open the iOS project in Xcode                       |
| `npm run deploy`      | Build and deploy to Cloudflare                      |

## Deploy

```sh
npx wrangler login
npx wrangler secret put TFNSW_API_KEY
npm run deploy
```

Open the deployed URL on a phone and use Add to Home Screen (iOS Safari) or Install (Chrome on Android).

### Native builds (Capacitor)

The app ID is `com.riotertrov97.nextstop` (`capacitor.config.ts`, Android `applicationId`). It is permanent once published; don't change it.

Workflow (the Android project is in `android/`, needs Android Studio or a JDK and the Android SDK):

```sh
export VITE_API_BASE=https://nextstop.<account>.workers.dev   # required, see below
npm run cap:sync      # build, then cap sync
npm run cap:android   # open in Android Studio, or: cd android && ./gradlew assembleDebug
```

Run `cap:sync` after every web change. Release APKs are built by GitHub Actions (see below). The Android manifest asks for internet and location (`ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`), and iOS asks with `NSLocationWhenInUseUsageDescription` in `ios/App/App/Info.plist` ("NextStop uses your location to find nearby stops and trips from where you are."). "Current location" uses `@capacitor/geolocation` in native builds and `navigator.geolocation` on the web (`currentPosition` in `src/lib/location.ts`). Run `cap:sync` after adding a native plugin, so the Android and iOS projects register it. Build outputs and the copied web assets are git-ignored.

A Capacitor app bundles `dist/client` (the Cloudflare plugin writes the client build there; no `server.url`) and serves it from `capacitor://localhost` (iOS) or `https://localhost` (Android), so relative `/api/*` calls would miss the Worker.

- `VITE_API_BASE` is empty or unset for the web, which keeps calling `/api/*` on its own origin.
- Native builds set it to the deployed Worker origin at build time, e.g. `VITE_API_BASE=https://nextstop.<account>.workers.dev npm run build`. A trailing slash is fine.
- The Worker answers CORS for `/api/*` only from `capacitor://localhost`, `https://localhost` and `http://localhost` (exact matches, listed in `worker/cors.ts`), never `*`.

#### Android release APK (GitHub Actions)

`.github/workflows/android-release.yml` builds the APK when a GitHub release is published, or by hand from the Actions tab (Run workflow). The APK goes into the run's artifacts (`NextStop-android`) and, for releases, onto the release itself. It runs on JDK 21, which Capacitor 8's generated Gradle config needs.

Settings (Settings, Secrets and variables, Actions):

| Name                        | Kind                            | Purpose                                                                                                             |
| --------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_BASE`             | Repository variable (or secret) | Required. The production Worker origin; the run fails without it                                                    |
| `MAPTILER_KEY`              | Secret                          | Map tiles (the same secret the Cloudflare deploy uses)                                                              |
| `ANDROID_KEYSTORE_BASE64`   | Secret                          | The release keystore, base64-encoded: `base64 -w0 release.keystore` (Linux) or `base64 -i release.keystore` (macOS) |
| `ANDROID_KEYSTORE_PASSWORD` | Secret                          | Keystore password                                                                                                   |
| `ANDROID_KEY_ALIAS`         | Secret                          | Key alias                                                                                                           |
| `ANDROID_KEY_PASSWORD`      | Secret                          | Key password                                                                                                        |

Without all four signing secrets the APK is signed with a debug key and named `*-debug-signed.apk`. It installs for testing, but a release-signed build can't update it in place (Android rejects the signature change, so users must uninstall, which erases the app's data).

Local release builds read the same names as environment variables, with `ANDROID_KEYSTORE_PATH` pointing to the keystore file instead of the base64 secret, or as Gradle properties in `~/.gradle/gradle.properties`. Never commit a keystore (`*.jks`, `*.keystore` and `*.p12` are git-ignored). Keep a backup of the release key: if it is lost, the published app can't be updated.

#### iOS ad hoc build (GitHub Actions)

`.github/workflows/ios-adhoc.yml` builds a signed ad hoc IPA when a GitHub release is published, or by hand from the Actions tab (Run workflow). It runs on a macOS runner and builds the committed Swift Package Manager project (`ios/App/App.xcodeproj`, scheme `App`; no CocoaPods). The IPA goes into the run's artifacts (`NextStop-ios`) and to the Firebase App Distribution tester groups in `FIREBASE_TESTER_GROUPS`. There is no TestFlight upload.

Settings (Settings, Secrets and variables, Actions); every one except `MAPTILER_KEY` is required:

| Name                              | Kind                            | Purpose                                                                                                        |
| --------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `VITE_API_BASE`                   | Repository variable (or secret) | The production Worker origin                                                                                   |
| `MAPTILER_KEY`                    | Secret                          | Optional. Map tiles (the same secret the Cloudflare deploy uses)                                               |
| `IOS_CERTIFICATE_BASE64`          | Secret                          | The Apple Distribution certificate with its key, exported as `.p12` and base64-encoded: `base64 -i dist.p12`   |
| `IOS_CERTIFICATE_PASSWORD`        | Secret                          | The `.p12` export password                                                                                     |
| `IOS_PROVISIONING_PROFILE_BASE64` | Secret                          | The ad hoc profile for `com.riotertrov97.nextstop`, base64-encoded: `base64 -i NextStop_AdHoc.mobileprovision` |
| `IOS_TEAM_ID`                     | Secret                          | The 10-character Apple Developer team ID                                                                       |
| `KEYCHAIN_PASSWORD`               | Secret                          | Any random string; locks the temporary keychain on the runner                                                  |
| `FIREBASE_APP_ID_IOS`             | Secret                          | The Firebase iOS app ID (`1:…:ios:…`, Project settings in the Firebase console)                                |
| `FIREBASE_SERVICE_ACCOUNT`        | Secret                          | A service account JSON key with the Firebase App Distribution Admin role                                       |
| `FIREBASE_TESTER_GROUPS`          | Secret                          | Comma-separated tester group aliases, e.g. `testers,family`                                                    |

- The ad hoc profile must list each tester's device UDID. A new device needs a new profile and an updated `IOS_PROVISIONING_PROFILE_BASE64`.
- `ios/ExportOptions.plist` holds no secrets: the workflow adds the team ID and the profile to a copy on the runner.
- The certificate and profile are installed into a temporary keychain and removed at the end of every run, even a failed one. Never commit `.p12` or `.mobileprovision` files.

## PWA

- Home screen shortcuts (Plan trip, Trip history, Alerts) are defined in the manifest in `vite.config.ts`. iOS ignores manifest shortcuts; Android and desktop show them.
- The service worker updates automatically and checks for a new version whenever the app returns to the foreground (`src/main.tsx`), which matters for iOS standalone apps that are rarely cold-started.
- If the frontend is served through a CDN such as CloudFront, send `Cache-Control: no-cache` for `index.html`, `sw.js`, `registerSW.js` and `manifest.webmanifest`, allow long caching for `/assets/*`, and invalidate the first three after each deploy. Otherwise installed apps keep the old version.
- Removing the app from the iOS home screen erases its local data. Use Settings, Backup to export a JSON file first and import it after reinstalling.

## Project layout

- `worker/` proxy: allow-listed Trip Planner endpoints, edge caching, protobuf vehicle decoding
- `shared/` types shared by the Worker and the app
- `src/api/` API client and TanStack Query hooks
- `src/lib/` time (Sydney timezone), line colours, occupancy, journey helpers
- `src/store/` saved trips, history and settings, stored in `localStorage`
- `src/lib/backup.ts` export/import of that local data as a JSON file
- `src/components/`, `src/routes/` UI

## Notes

- API times are UTC; request dates and times are sent as Sydney local time.
- Carriage loads exist only for Sydney Trains and Metro services that are running. The field numbers for the TfNSW carriage extension are in `worker/vehicles.ts` and should be checked against a live service.
- Data: Transport for NSW Open Data, CC BY. Map tiles: MapTiler and OpenStreetMap contributors.

# Getting started

The INATrace mobile app is for field staff. They register farmers and map their plots on Android
or iOS, offline if they need to, and send the records to the INATrace backend once they have a
connection. It is an [Expo](https://expo.dev/) app (React Native, TypeScript, expo-router), and
it keeps its data on the device in [Realm](https://www.mongodb.com/docs/atlas/device-sdks/).

## What you need

- Node, the version in `.nvmrc` (`nvm use`), with npm.
- For Android: Android Studio with an SDK and an emulator, or a device with USB debugging.
- For iOS: a Mac with Xcode, and an iOS simulator or a device.
- An INATrace backend to log in to. It can be a deployment you have an account on, or a local
  one: [inatrace-platform](https://github.com/agstack/inatrace-platform) runs the backend and the
  web frontend on your machine with `inatrace stack up`.
- A [Mapbox](https://www.mapbox.com/) account, for the map and plot screens: a public access
  token, and a secret token with the *Downloads: read* scope for the native SDK.

## Run it

```bash
git clone https://github.com/agstack/inatrace-mobile.git
cd inatrace-mobile
nvm use
npm ci                     # also applies patches/ through patch-package
```

Create `.env` in the repository root. The minimum is the server and the Mapbox tokens; every
setting is in [Configuration](configuration.md):

```env
EXPO_PUBLIC_API_URI=https://inatrace.example.org
EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN=pk....
RN_MAPBOX_MAPS_DOWNLOAD_TOKEN=sk....
```

Then build the app and start it on an emulator, simulator or connected device:

```bash
npx expo run:android       # or: npx expo run:ios
```

This is a native build, not Expo Go: the app has native modules (Realm, Mapbox and its own
server transport in `plugins/`). After the first build, JavaScript changes reload on their own;
a change to `app.config.js`, `plugins/` or a native dependency needs `run:android` or `run:ios`
again.

### Against a backend on your machine

Development builds accept plain HTTP for `localhost`, `127.0.0.1` and `10.0.2.2`; release builds
accept only HTTPS. The Android emulator reaches your machine at `10.0.2.2`, so with the platform's
dev stack on port 8000:

```env
EXPO_PUBLIC_API_URI=http://10.0.2.2:8000
ALLOW_CLEARTEXT=true
```

`ALLOW_CLEARTEXT` is read when the native project is generated: it lets Android send plain HTTP
at all. Set it only for local work, and run `npx expo run:android` again after changing it.

## Checks

The same checks run in CI for every pull request and every push to `main`:

```bash
npm run lint               # ESLint
npm run typecheck          # tsc --noEmit
npm run test:ci            # Jest, single run (`npm test` watches)
```

The tests need no device, emulator or backend.

## Next

- [Configuration](configuration.md): every `.env` setting.
- [Offline work and sync](offline-and-sync.md): what stays on the device and how it reaches the
  backend.
- [Multiple backend servers](multiple-servers.md): one app, several INATrace servers.
- [Building and releasing](building.md): store builds with EAS, iOS builds with Codemagic, and
  how a release is cut.

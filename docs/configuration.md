# Configuration

The app reads its settings from environment variables when it is built: from `.env` in the
repository root for a local build, from the build profile in `eas.json` for EAS, and from an
environment variable group for Codemagic.

Variables starting with `EXPO_PUBLIC_` are compiled into the app, where anyone with the app can
read them. They must never hold a secret.

## In the app

| Variable | Required | What it does |
|---|---|---|
| `EXPO_PUBLIC_API_URI` | yes | The default INATrace server, the root URL of its web frontend or gateway (the app calls `<url>/api/...`). It is preselected on the login screen. |
| `EXPO_PUBLIC_API_TEST_URI` | no | A second server offered on the login screen, such as a test instance. |
| `EXPO_PUBLIC_API_RW_URI` | no | A third server offered on the login screen. |
| `EXPO_PUBLIC_DOCUMENTATION_URI` | no | The page the app's documentation screen opens. |
| `EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN` | yes | The public Mapbox token (`pk.`) for the maps and offline map downloads. |
| `EXPO_PUBLIC_FARMER_CACHE_MAX_AGE_MS` | no | How long the farmer list on the device counts as fresh before the app fetches it again, in milliseconds. Default `300000` (five minutes); meant for testing. |

Users can also add servers of their own on the login screen; see
[Multiple backend servers](multiple-servers.md).

## For the build

| Variable | Required | What it does |
|---|---|---|
| `RN_MAPBOX_MAPS_DOWNLOAD_TOKEN` | yes | The secret Mapbox token (`sk.`, scope *Downloads: read*) that downloads the native Mapbox SDK during the build. The running app does not use it, but local and EAS builds still carry it: see [below](#the-mapbox-download-token-in-local-and-eas-builds). |
| `RNMAPBOX_MAPS_DOWNLOAD_TOKEN` | Codemagic | The same token under the name the Mapbox CocoaPod reads. The Codemagic workflow uses it so the token stays out of the generated app configuration; see [Building and releasing](building.md#ios-with-codemagic-and-testflight). |
| `IOS_BUNDLE_IDENTIFIER` | no | The iOS bundle identifier. Default `com.sunesis.inatracemobile`. |
| `IOS_BUILD_NUMBER` | Codemagic | The iOS build number for an upload to App Store Connect. |
| `ALLOW_CLEARTEXT` | no | `true` lets Android send plain HTTP to any host, for a backend on your machine. Leave it unset for anything you distribute; see [Getting started](getting-started.md#against-a-backend-on-your-machine-android). |

`IOS_BUNDLE_IDENTIFIER` and `ALLOW_CLEARTEXT` change the native projects, so they take effect
when those are generated: run `npx expo run:ios` or `run:android` again after changing them. A
different bundle identifier is a different App Store app: it does not update an existing
install, and does not carry over its local data.

The Android application ID is fixed at `com.sunesis.inatrace` in `app.config.js`.

## The Mapbox download token in local and EAS builds

The running app does not need `RN_MAPBOX_MAPS_DOWNLOAD_TOKEN`, but `app.config.js` still passes
it twice: to the `@rnmapbox/maps` plugin, which writes it into the generated native project (on
iOS, the Podfile), and into `extra`, which is compiled into the app's configuration. In a local
or EAS build, then, the secret token ends up inside the app, where anyone who has the app can read it.

Only the Codemagic workflow avoids this: it removes both entries from `app.config.js` before the
build, passes the token as `RNMAPBOX_MAPS_DOWNLOAD_TOKEN` (which the Mapbox CocoaPod reads
directly), and fails if the IPA contains it. Removing the token from the app configuration for
every build is tracked separately. Until then:

- give the token only the *Downloads: read* scope, and no other;
- use a token of its own for builds you distribute, so it can be revoked without affecting
  anything else, and rotate it if a build with it was shared more widely than intended.

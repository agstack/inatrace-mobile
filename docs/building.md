# Building and releasing

Local builds are in [Getting started](getting-started.md). This page covers the builds that go
to users: store builds with EAS, iOS builds with Codemagic, and how a release is cut.

## With EAS Build

[EAS Build](https://docs.expo.dev/build/introduction/) builds Android and iOS in Expo's cloud.
`eas.json` has three profiles:

| Profile | What it builds |
|---|---|
| `development` | A development client, for internal distribution |
| `preview` | An internal build to test, without the store |
| `production` | Store builds (an Android App Bundle), with the build number incremented |

The `development` and `production` profiles take the [settings](configuration.md) from the
environment of the build, so set them as EAS environment variables (or in your shell, for a
local `eas build`). The secret Mapbox token belongs in an EAS secret, never in `eas.json`. EAS
builds still compile that token into the app; see
[the Mapbox download token](configuration.md#the-mapbox-download-token-in-local-and-eas-builds).

```bash
npm install -g eas-cli
eas login
eas build --platform android --profile production     # or ios, or all
```

When the build finishes, download it from the link EAS prints or from the EAS dashboard.

## iOS with Codemagic and TestFlight

The `ios-testflight` workflow in `codemagic.yaml` builds an IPA and uploads it to App Store
Connect. Each operator configures their own Apple account and app:

1. Register the app and an explicit bundle identifier in Apple Developer and App Store Connect.
   Create an App Store distribution provisioning profile, and make the matching distribution
   certificate and private key available to Codemagic.
2. In the Codemagic account or team settings, register the App Store Connect API integration as
   `inatrace_app_store_connect`. Add the App Store profile under *Code signing identities* as
   `inatrace_app_store_profile`, and the certificate as `inatrace_distribution_certificate`.
   These names are what the workflow refers to; each account supplies its own credentials.
3. Create the environment variable group `inatrace_ios` with:
   - `IOS_BUNDLE_IDENTIFIER`: exactly the profile's bundle identifier;
   - `IOS_BUILD_NUMBER`: an unused positive integer for this app version;
   - `EXPO_PUBLIC_API_URI`, and if needed `EXPO_PUBLIC_API_TEST_URI`, `EXPO_PUBLIC_API_RW_URI`,
     `EXPO_PUBLIC_DOCUMENTATION_URI`, and `EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN`;
   - `RNMAPBOX_MAPS_DOWNLOAD_TOKEN`, as a secret: the secret Mapbox token. The workflow removes
     it from the app configuration before the build and checks that the IPA does not contain it.
4. Run the workflow. Increment `IOS_BUILD_NUMBER` before each further upload. Once Apple has
   processed the build, add it to a TestFlight group in App Store Connect.

The workflow does not submit the app for review and does not add testers. Signing is described
in [Codemagic's iOS signing guide](https://docs.codemagic.io/yaml-code-signing/signing-ios/).
Never commit Apple keys, certificates or tokens.

## Releases

A release starts from the version committed in both `package.json` and `app.config.js`, bumped in
a pull request of its own. The *Release: prepare* workflow runs the checks and drafts the GitHub
Release; publishing the draft creates the tag and starts the production builds on EAS. A
maintainer then submits a tested build to Google Play and App Store Connect.

The phases, the versioning rules and the one-time repository setup are in
[RELEASE.md](../RELEASE.md).

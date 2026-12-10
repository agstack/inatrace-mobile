# INATrace Mobile App

INATrace is a digital open-source solution designed to enhance the economic conditions of smallholder farmers by improving the traceability of global supply chains. Funded by the German Federal Ministry for Economic Cooperation and Development (BMZ) and implemented by GIZ, INATrace provides an efficient internal management system for cooperatives, digitally stores supply chain data, and supports compliance with regulations like the EU Deforestation Regulation (EUDR).

[Learn more on Google Play](https://play.google.com/store/apps/details?hl=en-US&id=com.sunesis.inatrace)  
[Learn more on App Store](https://apps.apple.com/us/app/inatrace/id6572305162)

Project is composed of 4 parts, coordinated from the [INATrace project hub](https://github.com/agstack/inatrace) (project-wide documentation and governance):

* [Frontend application](https://github.com/agstack/inatrace-frontend)
* [Mobile app](https://github.com/agstack/inatrace-mobile)
* [Java backend](https://github.com/agstack/inatrace-backend)
* [Coffee network](https://github.com/agstack/inatrace-coffee-network)

## Documentation

| Page | What it covers |
|---|---|
| [Getting started](docs/getting-started.md) | Requirements, running the app on an emulator or device, against a local backend, the checks |
| [Configuration](docs/configuration.md) | Every `.env` setting, for the app and for the build |
| [Offline work and sync](docs/offline-and-sync.md) | What stays on the device, and how records reach the backend |
| [Multiple backend servers](docs/multiple-servers.md) | One app, several INATrace servers, and what is kept apart |
| [Building and releasing](docs/building.md) | Store builds with EAS, iOS with Codemagic and TestFlight, releases |

The same pages are published at <https://docs.agstack.org/inatrace/mobile/>.

## Key Features

- **Polygon Mapping & Farmer Profiles**: Create detailed profiles for farmers and map field boundaries using GPS data, ensuring accurate records of cooperative members.

- **Offline Functionality**: Designed for remote areas with limited internet access, the app allows data collection offline, including farmer profiles and GPS data, synchronized with the backend from the sync screen once a connection is available.

## Quick start

```bash
git clone https://github.com/agstack/inatrace-mobile.git
cd inatrace-mobile
nvm use && npm ci
# create .env with EXPO_PUBLIC_API_URI and the two Mapbox tokens
npx expo run:android       # or: npx expo run:ios
```

What goes in `.env` is in [Configuration](docs/configuration.md); requirements and a local
backend are in [Getting started](docs/getting-started.md).

## Checks

The same checks run in CI (`.github/workflows/ci.yml`) for every pull request and every push to `main`, and again when a release is prepared (see [RELEASE.md](RELEASE.md)):

```bash
npm run lint                    # ESLint (Expo's universe/native rules with Prettier)
npm run typecheck               # tsc --noEmit
npm run test:ci                 # Jest, single run (`npm test` watches)
npm run test:coverage           # Jest with lcov in coverage/
node scripts/coverage-summary.js # coverage/coverage-summary.json and Markdown summary
```

CI uses the Node version in `.nvmrc`.

The coverage report only includes files loaded by the Jest tests; it is not
app-wide coverage. CI publishes `coverage/lcov.info` and
`coverage/coverage-summary.json` as the `mobile-coverage` artifact and does not
apply a coverage threshold.

## Releases

[RELEASE.md](RELEASE.md) describes how a release is cut: a pull request bumps the app version in
`package.json` and `app.config.js`, the *Release: prepare* workflow checks it and drafts the
GitHub Release, publishing the draft creates the tag and starts the production builds on EAS.

## Questions

- **User guides**: the [INATrace Documentation Site](https://inatrace-docs.vercel.app/).
- **Questions and discussion**: [INATrace mailing list](https://lists.agstack.org/g/inatrace).

## Contribution

Project INATrace welcomes contribution from everyone. See [CONTRIBUTING.md](CONTRIBUTING.md) for help getting started.

## License

Copyright (c) 2023 Antje ECG d.o.o., GIZ - Deutsche Gesellschaft für Internationale Zusammenarbeit GmbH, Sunesis ltd.

This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
If a copy of the MPL was not distributed with this file, you can obtain one at
https://mozilla.org/MPL/2.0/. The full text is in [LICENSE](LICENSE).

# Offline work and sync

The app is built for places without a connection. Farmers, plots and maps are kept on the
device, and records made offline wait there until the user syncs them.

## What is on the device

- **Farmers and plots**, in [Realm](https://www.mongodb.com/docs/atlas/device-sdks/), in one
  file per server and user ID. Logging in to another server or as another user opens a different
  file; nothing is mixed. See [Multiple backend servers](multiple-servers.md).
- **The farmer list** of the user's companies, fetched from the backend so it can be searched
  offline. It is refetched when it is older than five minutes and the list is opened with a
  connection, or on demand from the sync screen. A refresh replaces the list only when every
  company answered: a failed request leaves the saved list as it was.
- **Offline maps**: satellite map regions the user downloads from the *Map download* screen, to
  map plots without a connection.

## Recording offline

A farmer registered or a plot mapped without a connection is saved on the device as pending. A
plot can belong to a new farmer, still pending, or to a farmer already on the server.

Without an account, guest mode lets someone try the app and record data; syncing needs an
account.

## Syncing

Sync is started by the user from the sync screen, which lists what is pending. It needs a
connection and a logged-in user. Then:

1. Each pending farmer is sent, with their pending plots, to the company selected in the app.
2. Each remaining pending plot is added to its farmer on the server.

Every record is sent on its own. One that the server accepts is marked synced at once (a plot
is removed from the device, as it now lives on the server); one that fails stays pending for the
next sync, and the others are not held back by it.

Each request carries the record's local ID as an `Idempotency-Key` header, so a backend that
supports it can recognize a retry after an ambiguous answer (a timeout, a dropped connection)
instead of creating the record twice.

When the access token has expired, the app renews it with the refresh token and retries. If the
session cannot be renewed, it says so and offers to log in; the pending records stay on the
device untouched.

## Records from older versions

Versions before per-server storage kept everything in a single Realm file, `myrealm`. Its
records are kept, not deleted and not synced automatically. When it has pending records, the
sync screen offers to recover them into the current server and account, after the user confirms
they belong there. See [Multiple backend servers](multiple-servers.md).

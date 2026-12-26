# Native release operations (spec 102)

The release pipeline's obligation ends at store-ready, digest-recorded
artifacts. Everything on this page is the OPERATOR ceremony: store accounts,
signing identities, association files, review submission, rollout. None of it
is automated, because all of it involves external accounts, review timelines,
and judgments a pipeline cannot make.

## What the pipeline hands you

Per release tag, the record PR's artifact table lists per channel:
`channel · artifact · sha256 · signed`. Rules:

- The Android `.aab` is signed with the **upload key** (Secret Manager,
  spec-097 delivery). `signed: true`.
- The iOS artifact is an **unsigned** archive export (`signed: false`) — the
  Apple distribution identity is operator-held and never enters CI.
- A row exists only for an artifact whose build AND smoke job passed. A
  missing row is a failed release; do not ship around it.

Verify the digest of anything you are about to upload:
`shasum -a 256 <artifact>` must equal the record row. If it does not, you are
not holding the released bytes — stop.

## One-time setup (per tenant, per store)

1. **Apple**: App Store Connect app record under the tenant's iOS `appId`
   (from `tenants/<id>/manifest.json` → `native.ios.appId`); note the Team ID.
   Distribution certificate + provisioning profile stay in the operators'
   keychain custody — never in the repo, never in CI secrets.
2. **Google Play**: app record under `native.android.appId`. Enroll in Play
   App Signing; the CI upload key's certificate is registered there. The
   upload key itself lives in Secret Manager under the spec-097 registry.
3. **Association files** — the tenant origin must serve both documents or
   passkeys (R3) and deep links (R5) silently degrade on native:

   ```bash
   node scripts/native/generate-association-files.js --out /tmp/assoc \
     --tenant <id> --team-id <APPLE_TEAM_ID> \
     --android-cert-sha256 <APP_SIGNING_CERT_SHA256>,<UPLOAD_CERT_SHA256>
   ```

   Deploy the two files to `https://<tenant-domain>/.well-known/` (served
   `application/json`, no redirect, CDN-cacheable). Placeholder output
   (missing team id / fingerprint) is deliberately rejected by both
   platforms — fill both flags before deploying. Re-deploy whenever an appId
   or signing certificate changes.

   The **app signing** certificate (Play Console ▸ App integrity) is the one that
   counts for members: Play re-signs every install with it. With only the upload
   certificate listed, a build you sideload can use passkeys and one from Play
   cannot.

   Check what the origin really serves. The web server answers an unknown path with
   the app's own page and status 200, so look at the body, not the status:

   ```bash
   curl -sS https://<tenant-domain>/.well-known/apple-app-site-association | jq .webcredentials
   curl -sS https://<tenant-domain>/.well-known/assetlinks.json | jq '.[].target'
   ```
4. **Store-policy review checklist** (before FIRST submission, spec
   assumption): the mini-app section runs verified JS in the app's own web
   runtime (permitted model on both stores) — have the spec-073 verification
   summary ready for review questions; wagering surfaces may need
   jurisdiction declarations per store program. If a reviewer objects to a
   surface, the per-tenant/platform disable switch (spec FR-014) answers it
   by configuration, not an emergency release.

## Per-release ceremony

1. Confirm the release record PR is merged and its artifact rows are green.
2. **Android**: download the recorded `.aab`, verify the digest, upload to
   the chosen Play track (internal → closed → production). Play App Signing
   re-signs for distribution; the record still pins what we built.
3. **iOS**: download the recorded archive, verify the digest, open in Xcode
   (or `xcodebuild -exportArchive`) with the distribution profile, sign, and
   upload via the organizer/Transporter. The signed IPA's digest will differ
   from the record row (signing rewrites the bundle) — the record pins the
   ARCHIVE; note the uploaded build number matches the record's version
   derivation (`major*1e6 + minor*1e3 + patch`).
4. TestFlight / internal testing tracks are consumers of the same artifacts —
   same verification, smaller audience.
5. Update the support floor when a release retires older builds: publish
   `/.well-known/fairwins-native-support.json`
   (`{ "minimumVersion": "X.Y.Z", "updateUrl": "<store page>" }`) on the
   tenant origin. Absence of the file means "no floor claimed" — the app
   shows nothing (FR-015 is honest in both directions).

## Staged manual validation (device-bound flows)

CI's emulator/simulator smoke covers launch, sign-in gating, one live read,
and the lifecycle lock re-prompt. What only a physical device proves — run
before any store submission, record outcomes on the release issue:

- Passkey ceremony end-to-end on iOS and Android hardware, INCLUDING the PRF
  output check: sign in with a web-created passkey and confirm the same
  account (addresses match). On Android, a ceremony that signs in but cannot
  derive keys is a red stop (research R3a). On iOS it is the known gap of step 8.
  Steps below.
- Ledger over Bluetooth per
  `docs/runbooks/hardware-wallet-staging-validation.md` (native addendum).
- A share link from a messaging app landing on the linked surface through the
  unlock gate; the same link on a clean device serving the web app.

### Passkey device protocol

`src/test/native/passkeyBridge.test.js` runs the plugin's real JavaScript and
Capacitor's real bridge script, so what we SEND and how we read the answer is
covered. The Swift and Java halves, the operating system and the domain
association are not. Run this on one iPhone below iOS 17.4 if you have one, one on
the current iOS, and one Android phone with a Play-installed build. Record device,
OS version, build and result for each step.

**A CI artifact cannot pass step 4.** `.github/actions/native-prepare` builds the web
bundle without `VITE_BUNDLER_URLS_*` or any other public setting, so no network can
carry a passkey transaction and the app refuses before the passkey is asked. Mark step
4 "not possible on this build" until the native build gets the same settings as the
web build (tracked separately), or use a build made with them. Other surfaces that need
a setting are absent for the same reason; that is not a passkey fault.

1. **Sign up.** The sheet names the tenant's domain. The app opens on an account.
2. **Sign out, sign in again.** Same address.
3. **Web to app.** Sign in with a passkey made on the tenant's web app and synced to
   the phone. Same address as on the web. Then the reverse.
4. **Sign something** (not on a CI artifact, see above). Send a small transfer, and sign a
   message under Protect ▸ Verify and check it there. These are two separate paths to
   the passkey.
5. **App lock.** Turn it on, leave the app, return, unlock. Then, with the lock on and the
   app open, start something that asks for the passkey. The lock listens for the app
   leaving the foreground (`lib/native/lifecycle.js`: `willResignActive` on iOS, `pause`
   on Android), and the system's own Face ID or passkey sheet may count as that. Record
   whether the lock closes over the app while the sheet is up, whether the action still
   completes, and whether unlocking locks it again.
6. **Dismiss the sheet** at sign-in. The app returns to the choice and shows no error.
   On Android the cancellation is recognised by a few exact English sentences, and
   anything else is shown as an error. Also try it with the phone in another language,
   and record any text that appears.
7. **Leave the sheet open for more than 30 seconds** while signing in with a saved
   passkey, then finish. It must sign in, and no second sheet may open. The app gives up
   after two minutes; after that, a new try while the first sheet is still open is
   refused by the iOS plugin.
8. **Encryption keys.** Open a feature that needs them (Bitcoin, or a private wager).
   A build without settings has no Bitcoin; use Recovery ▸ Encryption key phrase there.
   On Android it must open what the same passkey opens on the web. **On iOS it cannot
   work with `@capgo/capacitor-passkey` 8.5.1**: its Swift side neither sends nor
   returns PRF. Sign-up, Recovery, Bitcoin and
   the direct wager form must say so before you act, and offer no button for it. Making an
   open challenge must still work there (not on a CI artifact), and must tell you to keep the
   four words yourself.

Known risk for iOS 17.4 and later, not settled by reading: there the plugin builds the
request with `ASPublicKeyCredentialClientData`, the interface Apple provides for web
browsers. If step 1 fails with an authorization or entitlement message while the
association file is served correctly, that is the first suspect, and it needs a change
in the plugin: no request from the app avoids that branch.

"Passkeys are not available: …" followed by a sentence about the domain means the
association file, the app id, or the signing certificate does not match.

### The same key from one passkey on web, iOS and Android (B-040)

`VITE_PASSKEY_MAKES_KEY_ENABLED` makes new accounts take their encryption key from their passkey. It is
**off by default** and set in no build. Do not set it for members until this has passed. If one platform
answers PRF differently, a member's Bitcoin wallet looks empty there.

**The iOS app can only take part as the place where the passkey is made.** `@capgo/capacitor-passkey` 8.5.1
has no PRF there, so the app offers no Bitcoin, no key phrase, no key registration and no key switch, and
says so. Steps 2 to 5 cannot be done in it. When the plugin gains PRF, run the row that is marked below
before the gap in `lib/native/runtime.js` is removed.

Use a staging build with the switch on, for web, iOS and Android, from the same commit. Make a **new
account for every row** of the table, with nothing of value in it (a little POL, if gas is not sponsored,
for step 4). A second row on the same account proves nothing: its key is registered, and the devices
already hold it. Never write down a PRF output, a key or a phrase. Compare the first Bitcoin address and
the key's short name (*Recovery → Encryption key phrase*, "In use here: Key …").

1. On device A, create an account. Check that the sign-up screen says what the passkey opens.
2. Unlock Bitcoin. Note the first `bc1q…` address and the key's name. Do not register the key.
3. On device B, with the passkey synced, sign in to the same account and unlock Bitcoin. The app must
   show no address. This alone is not a pass: a passkey whose mark was lost shows none either.
4. Under *Recovery → Encryption key*, choose **Register Encryption Key**. The sheet must be titled **"Use
   the key your passkey makes?"**. This is the step that tells a marked passkey from an unmarked one. If it
   is titled "Is this your first time?", the provider gave no mark back: record a fail for that provider,
   and do not answer yes. Otherwise choose **Use my passkey's key**. The name and the first address must
   equal those from step 2.
5. On device C, sign in and unlock. The key is registered now, so it must open **without** a question, with
   a notice that gives the same name. The first address must be the same.

| Provider | Create on | Then open on |
|---|---|---|
| iCloud Keychain | iOS app (step 1 only; use Safari on that iPhone for step 2) | Safari on macOS, Chrome on macOS |
| iCloud Keychain | Safari on macOS | Safari on iOS |
| iCloud Keychain | Safari on macOS | iOS app: **not possible with plugin 8.5.1**. It must open the account, say what it cannot do, and ask for no key |
| Google Password Manager | Android app | Chrome on Android, Chrome on a desktop |
| Google Password Manager | Chrome on a desktop | Android app |
| any (phone used through a QR code) | Android app | a desktop browser without the passkey |
| any, device B has signed in to another passkey account before | Android app | that device B |
| any, a passkey added under *Devices & controllers* on device A | Android app | device B, signed in with the **added** passkey |

For the last row, steps 3 and 4 differ: *Register Encryption Key* must say that the account's key comes from
its first passkey, and offer no sheet and no way to create a key.

Record device, OS and browser versions, and pass or fail per row. **Red stop**, for all providers, until it is
explained:

- a different name or address in step 4 or 5;
- a device that opens a wallet in step 3 without asking;
- a device C that **refuses** in step 5 ("we found another encryption key"). The registered key is the one
  from step 4, so a refusal means that this platform makes a different key from the same passkey.

A device without PRF must say that encrypted features are not available, and that is a pass. For the first
row it is not: the iOS app marks the passkey it makes, and does not ask for PRF support while making it. If
Safari then cannot open a key with that passkey, record a fail and do not enable the switch for iOS.

**A key switch and the other device** (B-040; applies to every account, whatever the switch above says). A
phrase works for its own account only, so the second key has to be made on that account. A and B are browsers
or the Android app; the iOS app cannot do any of these steps:

1. In browser A, create an account with `VITE_PASSKEY_MAKES_KEY_ENABLED` off and unlock Bitcoin. Do not
   register the key. In browser B, sign in with the same passkey and choose *Register Encryption Key ▸ First
   time: create my key*. The account now has two keys, and the one in B is registered.
2. Unlock Bitcoin in A. It must open A's own wallet **and** say that another encryption key is registered.
3. Restore the phrase from B in A, and switch to it. The review must say that it is already registered and
   that nothing is sent. The first address must be the one B shows.
4. Switch back in A. The review must name Polygon and who pays; **Register on Polygon and switch** sends one
   transaction. Reload B and unlock Bitcoin: B must keep its wallet and say that another key is registered.

To enable after a pass: add `--build-arg VITE_PASSKEY_MAKES_KEY_ENABLED=true` to the web build and the same
variable to the native builds, in one change. Do it only once most members no longer run a build from
before B-040, which does not know the mark. Turning it off later affects new accounts only.

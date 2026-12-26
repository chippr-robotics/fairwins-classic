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
     --android-cert-sha256 <UPLOAD_CERT_SHA256>
   ```

   Deploy the two files to `https://<tenant-domain>/.well-known/` (served
   `application/json`, no redirect, CDN-cacheable). Placeholder output
   (missing team id / fingerprint) is deliberately rejected by both
   platforms — fill both flags before deploying. Re-deploy whenever an appId
   or signing certificate changes.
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
  account (addresses match). A ceremony that signs in but cannot derive keys
  is a red stop (research R3a).
- Ledger over Bluetooth per
  `docs/runbooks/hardware-wallet-staging-validation.md` (native addendum).
- A share link from a messaging app landing on the linked surface through the
  unlock gate; the same link on a clean device serving the web app.

### The same key from one passkey on web, iOS and Android (B-040)

`VITE_PASSKEY_MAKES_KEY_ENABLED` makes new accounts take their encryption key from their passkey. It is
**off by default** and set in no build. Do not set it for members until this has passed. If one platform
answers PRF differently, a member's Bitcoin wallet looks empty there.

Use a staging build with the switch on, for web, iOS and Android, from the same commit. Use a new
account with nothing of value in it (a little POL, if gas is not sponsored, for step 4). Never write down a PRF output, a key or a phrase. Compare the first
Bitcoin address and the key's short name (*Recovery → Encryption key phrase*, "In use here: Key …").

1. On device A, create an account. Check that the sign-up screen says what the passkey opens.
2. Unlock Bitcoin. Note the first `bc1q…` address and the key's name. Do not register the key.
3. On device B, with the passkey synced, sign in to the same account and unlock Bitcoin. The app must
   **ask** and show no address.
4. Under *Recovery → Encryption key*, choose **Register Encryption Key**, then **Use my passkey's key**.
   The name and the first address must equal those from step 2.
5. On device C, sign in and unlock. The key is registered now, so it must open **without** a question, with
   a notice that gives the same name. The first address must be the same.

| Provider | Create on | Then open on |
|---|---|---|
| iCloud Keychain | iOS app | Safari on macOS, Safari on iOS, Chrome on macOS |
| iCloud Keychain | Safari on macOS | iOS app |
| Google Password Manager | Android app | Chrome on Android, Chrome on a desktop |
| Google Password Manager | Chrome on a desktop | Android app |
| any (phone used through a QR code) | either app | a desktop browser without the passkey |

Record device, OS and browser versions, and pass or fail per row. A different address, or a device that
opens a wallet in step 3 without asking, is a **red stop**. A device without PRF must say that encrypted
features are not available, and that is a pass. A device that asks "Is this your first time?" got no mark
back from the provider: record it as a fail for that provider and do not answer yes.

To enable after a pass: add `--build-arg VITE_PASSKEY_MAKES_KEY_ENABLED=true` to the web build and the same
variable to the native builds, in one change. Do it only once most members no longer run a build from
before B-040, which does not know the mark. Turning it off later affects new accounts only.

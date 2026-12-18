# macOS App Store 3.3.0 · build record

Release record required by `SOURCE.md` for store-only builds.

| Field | Value |
|---|---|
| Platform | macOS (Mac App Store, universal arm64 + x86_64) |
| Version / build | 3.3.0 (3.3.0) — host and widget `CFBundleVersion` match |
| Minimum macOS | 13.0 |
| Source commit | [`955a8b77`](https://github.com/ififi2017/Off-Work-Countdown/tree/955a8b77676951353f6108a17a01c5e5bd2bd2dc) (tag `desktop-v3.3.0`, merge of #443 on main) |
| Source archive | https://github.com/ififi2017/Off-Work-Countdown/archive/955a8b77676951353f6108a17a01c5e5bd2bd2dc.tar.gz |
| Package | `DoneAt-3.3.0-macappstore.pkg`, 17,799,842 bytes, SHA-256 `aa7555c727e17b225d4cb77ad32449c92ef104a6f51d15ddbdffcc7ec497cd3e` |
| Built | 2026-12-18, clean detached worktree at the tag, Rust 1.100.1, Xcode 27.3 (27C5035i) |

The GitHub desktop release `desktop-v3.3.0` was built from the same commit.

## Checks on the bundle

- Host `com.rainif.offworkcountdown.macappstore` and widget
  `com.rainif.offworkcountdown.macappstore.widget` signed with Apple
  Distribution (team 3GSK5B9S3T); `codesign --verify --deep --strict` passes.
- Both sandboxed, both with App Group
  `3GSK5B9S3T.group.com.rainif.offworkcountdown.macappstore`; App Store
  provisioning profiles (valid until 2027-08-18) embedded in both; neither
  carries `get-task-allow`.
- Store channel: no updater or process plugin code in the host binary, and no
  `latest-cn.json` mirror endpoint. The GitHub `latest.json` URL appears only in
  the embedded Tauri config, which the store build never reads.
- Includes the monospaced-digit menu bar title from #443
  (`owc_use_monospaced_digit_status_title` is linked).
- Embedded source notice (`licenses/source.txt`) names the clean commit above
  (no "uncommitted changes" marker).
- `.pkg` signed with 3rd Party Mac Developer Installer.

## Build

```bash
OWC_WIDGET_SIGNING_MODE=distribution OWC_APPLE_TEAM_ID=3GSK5B9S3T \
OWC_WIDGET_PROVISION_PROFILE=…/Off_Work_Countdown_Widget_App_Store.provisionprofile \
OWC_MACOS_PROVISION_PROFILE=…/Off_Work_Countdown_macOS_App_Store.provisionprofile \
APPLE_SIGNING_IDENTITY="Apple Distribution: … (3GSK5B9S3T)" \
OWC_INSTALLER_IDENTITY="3rd Party Mac Developer Installer: … (3GSK5B9S3T)" \
OWC_WIDGET_BUILD_NUMBER=3.3.0 \
  npx tauri build --config src-tauri/tauri.macappstore.conf.json \
  --config '{"bundle":{"macOS":{"bundleVersion":"3.3.0"}}}' \
  --target universal-apple-darwin --bundles app -- --no-default-features
node scripts/embed-macos-profile.mjs && npm run pack:macappstore
```

## Build number

App Store Connect lists the earlier macOS builds as 3.2.4 (3.2.40) and 3.2.5
(3.2.50); neither has a record in this repository. Build 3.3.0 is higher than
all of them, and `altool --validate-app` accepted it (no 90061). `CFBundleVersion` allows at most three integers, so a rebuild of
3.3.0 needs a number such as 3.3.1, and any later product version must then
use a build above the highest one uploaded.

## Upload (2026-12-18, owner-approved)

- `altool --validate-app`: no errors.
- `altool --upload-app`: succeeded, delivery
  `e9dadea1-4292-4fa7-80dc-926166d39798`; build 3.3.0 (3.3.0) processed as
  `VALID` (`APP_STORE_ELIGIBLE`).
- `asc:sync --apply --config app-store-connect/mac-os/3.3.0.json` created
  macOS 3.3.0 (`PREPARE_FOR_SUBMISSION`); App Store Connect carried the 3.2.5
  listing over, and the sync set What's New in all 20 localizations. A fresh
  plan has no changes.
- No build selected, nothing submitted.

Not yet done: selecting build 3.3.0, answering export compliance (the build
has no `usesNonExemptEncryption` value) and submitting for review.

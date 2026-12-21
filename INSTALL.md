# Installing and updating Daybook

Daybook runs in a web browser, installs as an app from the browser, and has an Android app.
Each copy keeps its own data on its own device. To move data between them, use a backup (see
[Moving to another device](#moving-to-another-device)).

## Web app

1. Open <https://jeanoperario0-sketch.github.io/daybook/> in Chrome (tested) or another Chromium
   browser such as Edge.
2. Set a six-digit PIN, then write down the recovery key Daybook shows you and type it back.
3. Install it so it opens like an app and works offline from its own icon:
   - **Computer (Chrome or Edge):** click the install icon at the right of the address bar, or
     open the browser menu and choose **Install Daybook**.
   - **Android (Chrome):** open the menu (⋮) and choose **Add to Home screen**, then **Install**.

Daybook works offline once the page has loaded. Nothing you write is sent anywhere: the site
only delivers the app's own files.

The web address is shared with other sites by the same publisher on `github.io`, which browsers
treat as one site. Daybook's data stays encrypted, but for the strongest protection use the
Android app. Details: [SECURITY.md](SECURITY.md#unresolved-risks), risk 10.

**Storage:** the browser may clear a site's data when the device runs out of space. Settings,
Storage shows whether Daybook's storage is protected from that; **Keep my data on this device** asks for it.
Installing Daybook usually grants it.

### Updating the web app

New versions download in the background. When one is ready, Daybook shows **A new version of
Daybook is ready**:

- **Reload now** starts the new version straight away. Saved work stays as it is; Daybook asks
  for your PIN again.
- **Later** keeps the current version. The new one starts the next time you open Daybook after
  closing every Daybook window.

A new version that changes how data is stored upgrades your data the first time you unlock it,
in steps that either finish completely or leave the data as it was.

## Android app

Requires Android 8.0 or later.

1. On the phone, open the release page:
   <https://github.com/jeanoperario0-sketch/daybook/releases/latest>.
2. Download `daybook-<version>.apk`.
3. Optional but recommended: check the file. On a computer, compare its SHA-256 with the
   `.sha256` file from the same release:
   - Windows (PowerShell): `Get-FileHash daybook-1.0.0.apk`
   - macOS or Linux: `shasum -a 256 daybook-1.0.0.apk`
4. Open the downloaded file. Android asks you to allow installs from your browser or file
   manager the first time: allow it for that app, then go back and tap **Install**.
5. Open Daybook, set your PIN and write down your recovery key.

Daybook asks for the microphone only when you record a voice note, and uses the camera app when
you take a photo.

### Updating the Android app

1. Download the new `daybook-<version>.apk` from the releases page.
2. Open it and tap **Update**. **Do not uninstall Daybook first**: uninstalling deletes its data.
3. Open Daybook and unlock it. Your entries, photos, voice notes and settings are kept.

Android installs an update only if it comes from the same publisher (it checks the signing key)
and has a higher version, so an older or altered file is refused.

## Moving to another device

1. On the old device: **Settings, Backup, Create backup**. Keep the file and your recovery key.
2. On the new device, install Daybook, and on the first screen choose **Restore from a backup**.
3. Choose the file, enter the recovery key, check what the backup holds, set a PIN and restore.

A backup made by the web app restores in the Android app and the other way round.

## Removing Daybook

- **Android:** uninstalling removes all of Daybook's data from the phone.
- **Web:** uninstalling the app, or clearing the site's data in the browser, removes all of its
  data from that browser.

Make a backup first if you may want the data again.

# Installing and updating Daybook

**Quickest way onto an Android phone:** open <https://jeanoperario0-sketch.github.io/daybook/install/> on the phone (or scan the QR code there
from a computer) and tap **Download for Android**.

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

Updates install automatically. Daybook checks for a new version when you open it, every hour,
and when you come back to it, and downloads it in the background. The new version starts by
itself the moment Daybook is locked (when you lock it, after the idle time, or when you next
open it), so it never interrupts something you are writing.

If you are using Daybook when an update arrives, it shows **A new version of Daybook is ready**:

- **Install now** starts the new version straight away. Saved work stays as it is; Daybook asks
  for your PIN again.
- **Later** hides the notice. The update still installs by itself the next time Daybook locks.

A new version that changes how data is stored upgrades your data the first time you unlock it,
in steps that either finish completely or leave the data as it was.

## Android app

Requires Android 8.0 or later. There are two ways to install it. Choose **Obtainium** if you
want updates to install automatically.

### With automatic updates (Obtainium)

[Obtainium](https://github.com/ImranR98/Obtainium) is a free, open-source app that installs
apps straight from their GitHub releases and keeps them up to date. Daybook itself never goes
online; Obtainium does the checking and downloading.

1. Install Obtainium from its
   [releases page](https://github.com/ImranR98/Obtainium/releases/latest) or from F-Droid.
2. On the phone, open <https://jeanoperario0-sketch.github.io/daybook/install/> and tap **Add to Obtainium**. (Or in Obtainium tap **Add
   App**, paste `https://github.com/jeanoperario0-sketch/daybook` and tap **Add**.)
3. Tap **Install**. Android asks you to allow Obtainium to install apps the first time: allow
   it, then go back and confirm.
4. Open Daybook, set your PIN and write down your recovery key.
5. In Obtainium's **Settings**, turn on background update checking and, on Android 12 or
   later, **background updates**. Updates then install by themselves; on older Android versions
   Obtainium shows a notification and you tap **Update**.

Install Daybook through Obtainium (not from the browser) so that later updates need no taps.
If Daybook is already installed, adding it to Obtainium still works: the first update asks you
to confirm, and the rest install by themselves.

### Manually

1. On the phone, open <https://jeanoperario0-sketch.github.io/daybook/install/> and tap **Download for Android**. The button always fetches
   the newest version (<https://github.com/jeanoperario0-sketch/daybook/releases/latest/download/daybook.apk>).
2. Optional: check the file. On a computer, compare its SHA-256 with `daybook.apk.sha256` from
   the [release page](https://github.com/jeanoperario0-sketch/daybook/releases/latest):
   - Windows (PowerShell): `Get-FileHash daybook.apk`
   - macOS or Linux: `shasum -a 256 daybook.apk`
3. Open the downloaded file. Android asks you to allow installs from your browser or file
   manager the first time: allow it for that app, then go back and tap **Install**.
4. Open Daybook, set your PIN and write down your recovery key.
5. Recommended: **Settings, Backup, Automatic backup, Choose folder**. Daybook then keeps an
   encrypted copy in that folder, which stays even if Daybook is uninstalled.

Android always asks for that one **Install** tap: no website can install an app without it.

Daybook asks for the microphone only when you record a voice note, and uses the camera app when
you take a photo.

### Updating the Android app

With Obtainium, updates install automatically (see above). To update by hand:

1. Open <https://jeanoperario0-sketch.github.io/daybook/install/> and tap **Download for Android** again: it downloads the newest version.
2. Open it and tap **Update**. **Do not uninstall Daybook first**: uninstalling deletes its data.
3. Open Daybook and unlock it. Your entries, photos, voice notes and settings are kept.

Either way, Android installs an update only if it comes from the same publisher (it checks the
signing key) and has a higher version, so an older or altered file is refused. A running Daybook
is closed for the update and starts locked.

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

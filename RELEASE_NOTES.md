# Daybook 1.1.0

**Released:** 2026-12-21 · **Build:** 10100 · **Data format:** schema 5 (unchanged)

Your diary now keeps itself safe on your phone, and Daybook is more fun to use.

## New in 1.1.0

- **Automatic backup to a folder on your phone (Android).** In **Settings, Backup, Automatic
  backup**, choose a folder once, for example *Documents/Daybook*. Daybook then saves an
  encrypted backup there by itself shortly after you make changes, and keeps the newest three.
  The files stay on your phone even if Daybook is uninstalled; reinstall it, choose **Restore
  from a backup** and pick the newest file. They open only with your recovery key.
- **Ticks drawn in ink.** Ticking off a task, a grocery item or a habit draws the tick and
  strikes the line through, with a short vibration on phones.
- **Milestones.** A habit reaching 7, 30, 100 or 365 in a row (or 4, 12, 26 or 52 weeks) gets a
  quiet stamp. A missed day never scolds.
- **On this day.** Today shows what you wrote on this date in earlier years.
- **Drawings on empty pages**, sketched in ink as they appear.
- **Celebrations** can be turned off in **Settings, Appearance**. Daybook also follows your
  device's reduce-motion setting.

Nothing about your data changes: 1.1.0 reads and writes the same data as 1.0.0.

## Get it

- **On the web:** open <https://jeanoperario0-sketch.github.io/daybook/> and install it from
  your browser's menu ("Install Daybook" or "Add to Home screen").
- **On Android:** open <https://jeanoperario0-sketch.github.io/daybook/install/> on your phone and tap **Download for Android**, or download
  `daybook.apk` from this release (its SHA-256 is in `daybook.apk.sha256`).

Step-by-step instructions: [INSTALL.md](INSTALL.md). How to use Daybook:
[USER_GUIDE.md](USER_GUIDE.md).

## Everything in Daybook

- **Journal** with titles, tags, categories, favourites, drafts, search, photos and voice notes.
- **To-Do** with due dates, priorities, categories and repeating tasks.
- **Groceries** with quantities, prices, budgets, quick add and shopping history.
- **Calendar** with events and everything else that has a date.
- **Mood**, **Habits** (with streaks) and **Goals** (with progress).
- **Dashboard** with today at a glance and "On this day".
- **Privacy:** a six-digit PIN locks Daybook, the database is encrypted, and a recovery key
  opens it if you forget the PIN. Daybook locks itself after five minutes without use (you can
  change this).
- **Backups:** encrypted backup files you save where you like, or automatically to a folder on
  your Android phone, restored with your recovery key on the same device or a new one.
- Light and dark themes, and layouts for phones, tablets and computers.

## Before you start

- **Write down your recovery key** when Daybook shows it. Nobody else can open your data or
  reset your PIN: there is no account and no server.
- **Turn on automatic backup** (Android), or **make a backup now and then** (Settings, Backup,
  Create backup) and keep the file somewhere other than the device. Removing Daybook, clearing the browser's site data or losing the phone removes
  everything that is not in a backup.

## Updating

- **Web:** updates install automatically. Daybook downloads a new version in the background
  and starts it the next time it locks, so nothing you are writing is interrupted. To get it
  sooner, choose **Install now** on the notice.
- **Android:** install Daybook through [Obtainium](https://github.com/ImranR98/Obtainium) and
  updates install automatically (see [INSTALL.md](INSTALL.md#with-automatic-updates-obtainium)).
  Or install the new APK over the old one by hand. **Do not uninstall first**: uninstalling
  deletes your data. Your entries and settings are kept, and Daybook upgrades its data the next
  time you unlock.

## Known limits

- Tested in Chrome on computers and Android phones. Edge, Firefox and Safari are not tested.
- The Android app is not in the Play Store. For automatic updates use Obtainium.
- On the web, someone who copies your browser's data could try PINs offline. On a computer that
  others use, lock Daybook when you leave it and keep backup files private. Details:
  [SECURITY.md](SECURITY.md#unresolved-risks).

Full list of changes: [CHANGELOG.md](CHANGELOG.md).

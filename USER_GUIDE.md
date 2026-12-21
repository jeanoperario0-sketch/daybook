# Daybook user guide

Daybook is a private notebook for your days: a journal, a to-do list, grocery lists, a
calendar, a mood log, habits and goals. It keeps everything on your device, encrypted, and
needs no account or internet connection. To install it, see [INSTALL.md](INSTALL.md).

## First start

1. **Choose a PIN:** six digits. Avoid easy ones: Daybook refuses repeated digits and straight
   runs such as 123456.
2. **Save your recovery key:** Daybook shows a key like `ABCD-EFGH-…`. Write it on paper and
   keep it somewhere safe, away from the device, then type it back to confirm.

The recovery key is the only way back in if you forget your PIN, and the only way to open your
backups. Nobody, including the people who make Daybook, can recover it for you.

Moving from another device? On the first screen choose **Restore from a backup** instead (see
[Backups](#backups)).

## Locking and unlocking

- Daybook always starts locked. Enter your PIN to open it.
- It locks itself after a time without use (five minutes unless you change it in **Settings,
  Lock automatically**), including time spent in the background.
- **Settings, Lock now** locks it straight away.
- After several wrong PINs Daybook makes you wait before the next try, a little longer each time.
- **Forgot your PIN?** on the lock screen lets you set a new PIN with your recovery key.

## The areas

Use the sidebar (on a computer) or the tab bar and **More** (on a phone) to move between them.

- **Dashboard:** today at a glance: events, tasks due, how many journal entries you wrote, your
  mood, habits still to do and goal progress.
- **Journal:** one entry per page, with a date, title, text, tags, a category and a favourite
  mark. Entries save as you type; an entry can stay a draft. Search finds words in titles and
  text. Attach photos (take one or choose from the device) and record voice notes.
- **To-Do:** tasks with a due date, priority, category and notes. Tasks can repeat (daily,
  weekly, monthly or yearly); completing one schedules the next. Lists show what is overdue,
  due today, upcoming and undated.
- **Groceries:** lists with quantities, prices and an optional budget. Quick add understands
  entries like "2 kg apples". Tick items off as you shop; the list shows what you have spent and
  what is left. Finished lists go to history and can be reused.
- **Calendar:** events by month and week, together with your other dated records on the days they
  belong to.
- **Mood:** a quick daily record of how you feel, with an optional note, and a summary over time.
- **Habits:** routines with a schedule (every day or every few days, on chosen weekdays, or a number of
  times a week).
  Tick them off each day and keep your streak.
- **Goals:** longer aims with a target or steps, and a progress bar.

Deleting something shows **Undo** for a moment.

## Photos and voice notes

- Photos and voice notes belong to a journal entry. They are encrypted on the device like
  everything else.
- The first photo or recording asks for permission to use the camera or microphone. If you said
  no, allow it in the device's or browser's settings for Daybook.
- **Settings, Check files** finds attachments that are missing or damaged.

## Backups

Your data lives only on this device. A backup is an encrypted file you keep somewhere else: on a
computer, a USB drive or cloud storage.

- **Make a backup:** **Settings, Backup, Create backup**, then choose where to save it. Settings
  shows the date of your last backup.
- **Restore on this device:** **Settings, Restore from a backup**, choose the file and enter your
  recovery key. Daybook checks the whole file first and shows what it holds next to what is here
  now. Restoring replaces everything currently in Daybook; you can make a backup of the current
  data first from the same screen.
- **Restore on a new device:** install Daybook and choose **Restore from a backup** on the first
  screen.
- **Automatic backup (Android):** **Settings, Backup, Automatic backup, Choose folder**, then pick
  or create a folder such as *Documents/Daybook*. Daybook saves an encrypted backup there by
  itself a little while after you make changes, and keeps the newest three. The folder is
  outside Daybook, so the backups stay if Daybook is uninstalled or the phone is reset with its
  storage kept. To get everything back, install Daybook, choose **Restore from a backup** and
  pick the newest `daybook-auto-…` file. **Back up now** saves one straight away; **Turn off**
  stops it and leaves the files where they are.

A backup can be opened only with the recovery key that was current when it was made. If you
create a new recovery key, make a new backup too.

## Appearance

**Celebrations** (Settings, Appearance) are the small touches: ticks drawn in ink, a pen stroke
through finished things, a short vibration on phones, a stamp when a habit reaches 7, 30 or 100
in a row, and drawings on empty pages. Turn them off there. If your device is set to reduce
motion, nothing moves either way.

**Settings, Theme:** light, dark, or the same as your device.

## Updates

- **Web app:** updates install automatically the next time Daybook locks. If one arrives while
  you are using Daybook, **Install now** on the notice starts it straight away.
- **Android:** installed through Obtainium, updates install automatically. Otherwise install
  the new APK over the old one, without uninstalling. See
  [INSTALL.md](INSTALL.md#updating-the-android-app).

**Settings, About** shows your version, build and data format: quote them when you ask for help.

## Privacy

- Daybook sends nothing over the internet. The web version only downloads its own files.
- The database, photos, voice notes and backups are encrypted. The PIN is never stored.
- Screenshots of Daybook are blocked on Android while it is locked or showing your recovery key.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| "Daybook is open in another tab." | Daybook runs in one tab at a time. Close the other tab or window. |
| "That PIN is not right." | Try again. After several tries you must wait; use **Forgot your PIN?** with your recovery key. |
| A backup is refused as damaged or for a newer version | Use another backup, or update Daybook first. Your current data is not changed. |
| Photos or voice notes show as missing | **Settings, Check files**. A restore from a backup that contains them brings them back. |
| The browser cleared Daybook | Restore from your latest backup. Install Daybook and use **Keep my data on this device** to make this less likely. |

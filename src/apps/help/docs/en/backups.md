# Backups

Nexus keeps your data only in this browser. Clearing the browser's data, a broken disk or a new
computer would lose it, so make backups.

## Making a backup

Open Settings → Backup & Restore and choose **Download backup**. You get one `.nexus-backup` file
with all files (also those in the trash), settings and app data of the open profile. With a password,
the file is encrypted (AES-GCM); **if you forget the password, nobody can open the backup**.

Not in the backup:

- **Other profiles:** open each profile and make a backup there.
- **The name, color and lock of the profile:** set them again on a new device.
- **API keys of AI providers**, if the backup has no password.
- **Damaged records** that Nexus has put aside (Settings → Storage).

What you encrypted in Vault, Journal or Notes stays encrypted in the backup. You need the same password
to open it after a restore.

Nexus reminds you to back up every 14 days; change or turn off the reminder on the same page.

## Restoring

Choose **Choose a backup file…**. Nexus shows what's inside (date, profile, size, version) before
anything changes. Then pick:

- **Replace:** this profile's data is deleted and the backup is loaded. Files that
  are not in the backup and unsaved text are gone. Make a backup first if you still need them.
- **Merge:** the backup's data is added. For items that exist in both, you choose: keep yours, or
  overwrite them with the backup. If Vault or Journal has another password here than in the backup,
  your password and your encrypted entries are always kept.

If the profile is open in another tab, close that tab first. If a restore fails, for example because the
storage is full, nothing is changed. Nexus checks the file first and does not load a damaged one.

Nexus reloads afterwards. Backups from older versions are upgraded automatically. Plugins ask for their
permissions again.

## Sync Folder

**Sync Folder** on the same page (Chrome, Edge and other Chromium browsers) copies the files of your home
folder to a folder on your disk and back, each time you choose **Sync Now**. A file you delete on one side is
also deleted on the other. It does not copy empty folders, hidden folders such as `.config`, the trash,
settings or app data. It does not replace a backup.

## Keep data safe in the browser

In Settings → Storage, **Keep data permanently** asks the browser not to delete Nexus data when
space runs low. Safari may still remove data of sites you haven't used for a while, another
reason for backups.

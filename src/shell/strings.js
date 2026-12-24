// @ts-check
// Strings needed before the kernel's i18n is ready (update prompts from the Service Worker).

const en = {
  updateAvailable: 'Update available — reload to get the new version.',
  reload: 'Reload',
  offlineReady: 'Nexus is ready to work offline.',
  loadFailed: 'A part of Nexus could not be loaded. Check your connection, then reload to get the current version.',
  dismiss: 'Dismiss',
  bootTitle: 'Nexus is starting',
  bootSkip: 'Press any key to skip (hold Shift for Safe Mode)',
  bootSafeMode: 'Safe mode active (plugins & custom CSS paused)',
  stalledTitle: 'Your browser storage does not answer',
  stalledBody:
    'Nexus keeps trying. Your files are not deleted. Close other Nexus tabs or restart the browser if this takes long.',
  stalledEmpty: 'Start without my files',
  lostTitle: 'Your browser storage was closed',
  lostBody:
    'Nexus can no longer save changes. The browser closed its storage, for example because its data was deleted or the disk has a problem. Copy text you have not saved, then reload.',
  lostStay: 'Stay here',
  failedTitle: 'Nexus could not start',
  failedBody: 'Your files are not deleted. Reload to try again or to choose another profile.',
  bootSteps: {
    storage: 'Opening storage…',
    profile: 'Loading your profile…',
    settings: 'Reading settings…',
    theme: 'Applying the theme…',
    files: 'Mounting files…',
    services: 'Starting services…',
    migrations: 'Checking saved data…',
    apps: 'Registering apps…',
    search: 'Building the search index…',
    ready: 'Ready',
  },
};

/** @type {typeof en} */
const de = {
  updateAvailable: 'Update verfügbar – neu laden, um die neue Version zu erhalten.',
  reload: 'Neu laden',
  offlineReady: 'Nexus ist bereit für die Offline-Nutzung.',
  loadFailed:
    'Ein Teil von Nexus konnte nicht geladen werden. Prüfe deine Verbindung und lade dann neu, um die aktuelle Version zu erhalten.',
  dismiss: 'Schließen',
  bootTitle: 'Nexus startet',
  bootSkip: 'Beliebige Taste zum Überspringen (Shift für abgesicherten Modus)',
  bootSafeMode: 'Abgesicherter Modus aktiv (Plugins & eigenes CSS pausiert)',
  stalledTitle: 'Der Browser-Speicher antwortet nicht',
  stalledBody:
    'Nexus versucht es weiter. Deine Dateien sind nicht gelöscht. Schließe andere Nexus-Tabs oder starte den Browser neu, wenn es lange dauert.',
  stalledEmpty: 'Ohne meine Dateien starten',
  lostTitle: 'Der Browser-Speicher wurde geschlossen',
  lostBody:
    'Nexus kann keine Änderungen mehr speichern. Der Browser hat seinen Speicher geschlossen, zum Beispiel weil seine Daten gelöscht wurden oder der Datenträger ein Problem hat. Kopiere nicht gespeicherten Text und lade dann neu.',
  lostStay: 'Hier bleiben',
  failedTitle: 'Nexus konnte nicht starten',
  failedBody:
    'Deine Dateien sind nicht gelöscht. Lade neu, um es noch einmal zu versuchen oder ein anderes Profil zu wählen.',
  bootSteps: {
    storage: 'Speicher wird geöffnet …',
    profile: 'Profil wird geladen …',
    settings: 'Einstellungen werden gelesen …',
    theme: 'Design wird angewendet …',
    files: 'Dateien werden eingebunden …',
    services: 'Dienste werden gestartet …',
    migrations: 'Gespeicherte Daten werden geprüft …',
    apps: 'Apps werden registriert …',
    search: 'Suchindex wird aufgebaut …',
    ready: 'Bereit',
  },
};

/** @param {readonly string[]} languages browser preference list */
export function pickStrings(languages) {
  const lang = languages
    .find((l) => /^(en|de)\b/i.test(l))
    ?.slice(0, 2)
    .toLowerCase();
  return lang === 'de' ? { locale: 'de', t: de } : { locale: 'en', t: en };
}

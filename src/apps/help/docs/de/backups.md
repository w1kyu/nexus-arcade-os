# Backups

Nexus speichert deine Daten nur in diesem Browser. Gelöschte Browserdaten, eine defekte
Festplatte oder ein neuer Computer würden sie verlieren – mach also Backups.

## Ein Backup erstellen

Öffne Einstellungen → Sichern & Wiederherstellen und wähle **Backup herunterladen**. Du bekommst
eine `.nexus-backup`-Datei mit allen Dateien (auch denen im Papierkorb), Einstellungen und App-Daten des
offenen Profils. Mit Passwort wird sie verschlüsselt (AES-GCM); **wenn du das Passwort vergisst, kann
niemand das Backup öffnen**.

Nicht im Backup:

- **Andere Profile:** Öffne jedes Profil und erstelle dort ein Backup.
- **Name, Farbe und Sperre des Profils:** Stelle sie auf einem neuen Gerät neu ein.
- **API-Schlüssel von KI-Anbietern**, wenn das Backup kein Passwort hat.
- **Beschädigte Einträge**, die Nexus zur Seite gelegt hat (Einstellungen → Speicher).

Was du in Tresor, Tagebuch oder Notizen verschlüsselt hast, bleibt im Backup verschlüsselt. Nach dem
Wiederherstellen brauchst du dafür dasselbe Passwort.

Nexus erinnert dich alle 14 Tage an ein Backup; ändern oder abschalten kannst du das auf
derselben Seite.

## Wiederherstellen

Wähle **Backup-Datei wählen …**. Nexus zeigt den Inhalt (Datum, Profil, Größe, Version), bevor
sich etwas ändert. Dann wähle:

- **Ersetzen:** Die Daten dieses Profils werden gelöscht und das Backup geladen. Dateien, die nicht im
  Backup sind, und ungespeicherter Text sind dann weg. Erstelle vorher ein Backup, wenn du sie noch brauchst.
- **Zusammenführen:** Die Daten des Backups kommen hinzu. Bei Einträgen, die es in beiden gibt, wählst du:
  deine behalten oder mit dem Backup überschreiben. Haben Tresor oder Tagebuch hier ein anderes Passwort
  als im Backup, bleiben dein Passwort und deine verschlüsselten Einträge immer erhalten.

Ist das Profil in einem anderen Tab offen, schließe zuerst den anderen Tab. Schlägt das Wiederherstellen fehl,
zum Beispiel weil der Speicher voll ist, ändert sich nichts. Nexus prüft die Datei zuerst und lädt keine
beschädigte.

Danach lädt Nexus neu. Backups älterer Versionen werden automatisch aktualisiert. Plugins fragen erneut nach
ihren Berechtigungen.

## Sync-Ordner

Der **Sync-Ordner** auf derselben Seite (Chrome, Edge und andere Chromium-Browser) kopiert die Dateien deines
Heimatordners in einen Ordner auf deinem Datenträger und zurück, jedes Mal wenn du **Jetzt synchronisieren**
wählst. Eine Datei, die du auf einer Seite löschst, wird auch auf der anderen gelöscht.
Leere Ordner, versteckte Ordner wie `.config`, Papierkorb, Einstellungen und App-Daten kopiert er nicht. Er
ersetzt kein Backup.

## Daten im Browser sichern

Unter Einstellungen → Speicher bittet **Daten dauerhaft behalten** den Browser, Nexus-Daten nicht
zu löschen, wenn der Platz knapp wird. Safari kann Daten länger nicht genutzter Seiten trotzdem
entfernen – noch ein Grund für Backups.

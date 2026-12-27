# Changelog

All notable changes to Nexus Arcade OS are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/) (`0.N.0` = phase N).

## [Unreleased]

### Fixed

- Settings keeps a click on a page name in Safari when a setting finishes saving during the click.
- Security: the login screen checks a profile again when you choose it. Before, a profile that got a PIN in another tab meanwhile opened without it.
- Security: wrong PINs count per profile on this device. Before, "Switch profile" or a reload gave five new attempts.
- Security: a reload of the login screen stays there. Before, it opened the last profile without a lock.
- Each profile has its own system log and its own CS Lab syllabus. Before, all profiles shared them, and the log names files.
- Two tabs at the very first start make one profile, and so does a double click or double Enter on Create or Try Demo Profile. Before, there were two.
- A reload keeps the profile of the tab. Before, it opened the profile that another tab had used last.
- A profile that another tab deletes no longer leads to an empty page on the login screen, and a desktop that has it open says that nothing can be saved any more.
- A profile name or picture changed in one tab while another tab changes the PIN is no longer lost, and a deleted profile no longer comes back.
- With a full disk, Nexus opens your files so that you can delete some. Before, it showed an empty new desktop.
- When Nexus cannot start, a message says why and offers a reload. Before, the page stayed empty.
- Login screen: every button can be reached on small screens, at 200 % zoom, with many profiles and with long names.
- Settings → Profiles & Lock: Enter confirms the PIN and password dialogs, their errors are in your language, and each Delete button names its profile to screen readers.
- The top bar and other views show a new profile name or picture at once. Before, only after a reload.
- Setup and tour keep the keyboard focus on their buttons, setup names the accent colors, and the tour shows Cmd instead of Ctrl on a Mac.
- Profile cards contain the dock and the widgets, and applying a card works. Before, it failed with an error. A card from an older version has no layout and keeps yours.
- A click on a reminder opens what it is about: Calendar shows the event on its date, Tasks shows the task, and other apps open. It works on the message on the desktop, in the notification center (also after a reload) and on a system notification, and with the keyboard. Before, the click did nothing. A plugin's reminder can only run what the plugin itself may run.
- Calendar: the command palette finds events by title, place and description, and opens them on their date. Before, it did not find them.
- Calendar: in the day and week view, the all-day row stays in line with the days when the event form is open. Before, a long title pushed holidays and events under the wrong day.
- Calendar: the start and end date in the event form no longer overlap.
- Calendar: the .ics export breaks long lines as the standard asks for, so that other calendars read long descriptions.
- Calendar: moving a monthly or yearly event with "all events" puts every one on the same day of its month, also over the end of a month (30 April to 1 May). Before, the others landed on wrong days or were missing.
- Calendar: a day with more than four events says so in the month view ("+2 more"), and a click on it opens that day. Before, the others were missing without a hint.
- Calendar: events at the same time are side by side in the day and week view. Before, one covered the other.
- Calendar: the .ics import understands more: several days of a month, the last day of a month, "the last workday", additional dates (`RDATE`), Windows time zone names from Outlook and reminders at a fixed time. Cancelled events are no longer added. A message lists what Calendar cannot take over, such as a repeat rule it does not support. Before, such events got wrong dates or times without a word.
- Calendar: "This event only" also changes the reminders and the calendar of that one event. Before, it ignored them. The repeat rule belongs to the whole series, so the form no longer lets you change it for one event.
- Calendar: text in the event form is no longer lost when you open another event, make a new one or close the window: Calendar saves it first. If it cannot be saved, the form stays open and you get a message. A reload brings unsaved input back, and the X asks before it drops it.
- An app that starts slowly no longer jumps in front of an app you opened after it, and neither does a new Terminal. When you close the newer one, the slow one gets the keyboard.
- Security: the AI provider switch in Settings no longer stores the API key as plain text. A key that was stored that way is encrypted at the next start.
- Settings → Shortcuts: closing Settings while it waits for a new key combination no longer leaves all shortcuts turned off.
- Security: a shortcut recording left open in Settings no longer weakens the lock screen. Before, it took the first key of the PIN and turned the shortcuts on again, so the command palette opened over the locked desktop.
- A held-down key no longer counts as the new combination in Settings → Shortcuts.
- An app that restores its window while the window still minimizes keeps it on screen.
- Removing a workspace gives the keyboard to the window you used last on the workspace you see. Before, it could go to another window or to none.
- On phones, Home minimizes every window. Before, one could stay open.
- A dock change or app launch made while the session is being saved is no longer lost.
- Backup restore in "merge" mode: when a backed-up folder meets a file with the same path, the folder and everything in it are skipped and counted. Before, its files were written where no folder showed them. Files that an older merge left in such a place are skipped too.
- Settings: a page refresh no longer swallows a click. The refresh now waits until the mouse button is released.
- Tasks, Calendar, Files, Journal, Habits, Budget, Bookmarks, Snippets, Clipboard, Clock and Profile, and the Habits, Journal and Pomodoro widgets no longer lose a click. Before, a click did nothing when the app redrew its window while the mouse button was down, for example right after you completed a task.
- When the browser storage does not answer, Nexus shows a message and keeps trying. Before, it started with an empty desktop after 5 seconds, as if all files were gone. You can still start without your files.
- Security: a document from somewhere else can no longer run scripts. Before, Write ran the scripts in an opened HTML, Markdown or .ndoc file, with access to everything in the profile; Automata and Graph Lab had the same problem with a loaded state file.
- Opening a document from Files shows it. Before, Write, Whiteboard, Mind Map, Pixel Art, Present, Sheets and PDF started empty. A damaged, foreign or imported file also opened as a blank document, and the next save wiped it: now imported files open, and for the others you get a message and the file stays as it is. Present keeps an opened Markdown file Markdown, and Write keeps the line breaks and the format of text files.
- Top bar: removing or adding a workspace updates the workspace buttons at once, also when another workspace is open.
- Write, Whiteboard, Mind Map, Present, Pixel Art, Sheets and Code ask before unsaved changes are lost (close, New, Open), and bring unsaved work back after a reload. Sheets can save its workbook (.nsheet).
- Paint opens images and paintings from Files, saves images as real image files (they were written as text and could not be opened again; such files can be read again), asks before unsaved changes are lost and brings them back after a reload.
- Whiteboard, Mind Map, Pixel Art, 2048, the arcade games, Sudoku, Minesweeper, Synth and Reaction Trainer no longer react to keys typed in another window, a dialog or the command palette: typing in Write or Edit lost characters and changed the other document.
- Write, Whiteboard, Mind Map and Paint use the normal Save dialog: they ask before replacing a file, and a failed save is reported instead of lost. Present and Pixel Art report a failed save too.
- Notes: a note no longer comes back after it was moved to the trash or renamed, a note that Files or another window moves to the trash leaves the open window too, an encrypted note is saved before it locks, a failed save is shown, and two windows no longer overwrite each other. The Trash view of Notes shows the deleted notes again.
- Tasks and Calendar take over changes made in another tab or by a terminal command, instead of writing their old copy back with the next save. Text you type in the quick-add or search box stays there meanwhile.
- Sudoku: the keys W, A, S, D (move), N (notes) and H (hint) work. Reaction Trainer: the number memory test takes your answer; before, it could not be finished.
- Importing files keeps every file and every byte: two files with the same name no longer replace each other, text that is not UTF-8 is not damaged, and a name with a backslash no longer stops the import.
- Edit, Code, Write, Mind Map and Present no longer damage text files that are not UTF-8 (Edit opens them read-only), and Edit gets the unsaved text of every browser tab back after a reload and says so when the file has changed since.
- Notes and Edit keep the last words typed before the browser tab is closed or reloaded. Before, up to 0.8 seconds of typing were lost. (An encrypted note still needs that time: its text is never stored readable.)
- Sync Folder: a file that cannot be read or written no longer stops the whole sync; Settings lists the files that were left out. On a disk that ignores upper and lower case (macOS, Windows), two files such as Note.md and note.md no longer overwrite each other, and renaming a file only in case no longer deletes it.
- A backup shows one moment in time. Before, a change during the export could be in one part of the backup and missing in another.
- When the browser closes the storage while Nexus runs (its data was deleted, or the disk has a problem), Nexus reconnects, or tells you that changes can no longer be saved. Before, every later save failed without a word.
- Write keeps the doctype, the head and the styles of an HTML file that you open and save again. Before, only the text of the page was left. If the page contains parts that Write cannot keep (scripts, forms, comments), it asks before it saves.
- The file dialogs of Calendar (Import .ics, Export) and Chat (attach a text file) show only the files that fit and suggest a file name. Before, they listed every file and the name was empty.
- Calendar and Focus come back after a reload as you left them (view, date and overlays; tab, phase, task and blocked apps). Before, they started from the beginning.
- Opening a file from Files works in Beat Lab (.nbeat), Synth (.nsynth), Music (audio files), Calendar (.ics, adds the events) and Flashcards (.apkg and .csv, into a new deck). Before, these apps started and ignored the file. The Load button of Synth lets you choose the preset; before, it always took the first one.
- Files no longer offers Whiteboard for SVG files or Pixel Art for GIF files: they can export these formats, but not open them. Flashcards is no longer offered for shared text, which it ignored.
- A window that you open, move or close right before a page reload is no longer forgotten. Before, the changes of the last 0.6 seconds were lost.
- Pixel Art waits until an opened file is loaded. Before, a save right after the start could replace the file with an empty sprite.
- Notes keeps the text of every note that could not be saved, shows the failure and asks before it closes. Before, a failed save was forgotten when you worked on the next note already.
- Undo and Redo count as a change in Write, Whiteboard and Mind Map. Before, a document that you changed with Undo after the last save closed without a question, and the undone state was lost.
- Tasks that come from another app are always saved: a study plan from Exams, a task from the AI assistant and the time from Focus were lost when Tasks was closed, although a message said they were saved. The due date of a study plan and the date and priority from the assistant are kept, and a checklist item from Notes no longer becomes two tasks when Tasks is open.
- Beat Lab, Synth and Music tell you when a project, an export, a preset or an imported song could not be saved. An imported song no longer replaces another one with the same file name.
- Text that is shared with Tasks, Notes or Edit arrives also when the app was closed. Before, the app only opened. Edit now also keeps shared text and a file dropped from your computer after a reload; before, they were gone if you had not typed in them.
- Photos shows the picture that you opened, and an imported picture no longer replaces another one with the same file name. A picture that cannot be saved is reported. Before, it was gone after a reload without a word.
- Photos: Save Copy and Overwrite use the picture in the editor. Before, a running slideshow could move on, and the edited picture replaced another photo. Overwrite asks first if another app or window changed the file.
- Flashcards imports Anki decks (.apkg) again. Before, every import failed, because the security rules of the page block the WebAssembly that it used. A deck in the new Anki format is refused with a hint instead of one card "Please update".
- Undo in Write, Whiteboard, Mind Map and Pixel Art stops at the document that is open. Before, Undo after New, Open or a template brought the previous document back, and the next save wrote it into the file you had opened.
- Journal shows your entries again. Before, its window stayed empty or did not change once there was an entry.
- Journal: New Entry makes a new entry, also a second one on the same day. Before, it opened the newest entry, and the save replaced it. A click in the list opens that entry, and Edit shows its text.
- Journal keeps the text you type while you search, or while the Terminal or another window changes the journal, asks before unsaved text is lost, and brings it back after a reload (stored encrypted if the journal has a password). Before, the text was gone. If an entry was changed in two places, both texts are kept.
- Security: a password for the Journal can be set again, and it also encrypts the entries that exist already. Before, the dialog was empty, and old entries would have stayed readable in the storage. Titles, dates and moods are not encrypted.
- Journal: an entry that cannot be decrypted says so and cannot be edited. Before, it looked empty, and an edit replaced its text.
- Journal: a mood set in the Terminal or the widget goes to the entry you wrote last that day and never replaces an entry. The commands New Entry and Lock work, also when the Journal is open. Mood Analytics shows its numbers again.
- "Today" is the day on your clock in Journal, Habits, Budget, Notes (daily note), Exams, Timetable, Sudoku (daily puzzle), Chess (PGN) and `date --iso` in the Terminal. Before, it was the UTC day: in Germany, what you wrote between 0:00 and 1:00 (2:00 in summer) was stored under the day before. Entries that you have keep their date.
- Timetable: week A or B changes at midnight, also after a clock change. Before, it changed at noon, so the "next course" could come from the wrong week. `timetable next` in the Terminal and in the palette also uses the right week. Before, it always used week A.
- Sheets: YEAR, MONTH and DAY give the right day west of Greenwich (before, the day before), and NOW() in a cell with the date format shows the same day as TODAY().
- Files: Undo of a new file, a new folder or a copy moves it to the trash. Before, it was deleted for good, with everything you had put into it since.
- Terminal: an empty argument, for example `rm -r "$UNSET"`, is an error. Before, it meant the current folder. A file that `mv` or `cp` should overwrite comes back when the command fails; before, it stayed in the trash. `>>` keeps the content of a file that is not UTF-8 text.
- Terminal: `mv` into or out of the trash works like the trash in Files. Before, a file that you moved out could not be opened or renamed in Files, and a file that you moved in could not be restored.
- Files: a folder with ":" in its name, such as "Uni: Mathe", works like every other folder. Before, New, Paste, Up and the search did not work in it.
- Desktop: a rename goes on when another app or tab changes a file on the desktop. Before, the half-typed name was saved. Cut and paste in place no longer renames "a.txt" to "a (2).txt".
- Clipboard: the history also shows what you copy in another tab, and no longer overwrites it. The search works (before, typing in it did nothing), and a snippet editor that is open stays open when something is copied.
- PDF Tools asks before collected pages are lost, brings them back after a reload, and saves the pages as you see them. Before, Save wrote the old PDF when you had turned, moved or removed a page after Create PDF. Images can be dropped into the window, and a file that is not an image or a failed save is reported.
- Terminal: the commands of the tool apps (`diff`, `uuid`, `color`, `turing`, `graph`, `cslab` and more) print their result; before, they printed nothing. `paint`, `present`, `pdf`, `video`, `record`, `screenrecord` and `camera` start their app with the file you typed; before, they failed, like the palette commands of Video, Camera and the recorders. A relative path counts from the current folder.
- Code shows the names of files, tabs and console lines; before, these were blank. New Web Project makes a new folder each time, and New File refuses a name that is taken; before, both emptied or replaced the file that was there. Delete works and moves the file to the trash. The live preview loads the CSS, scripts and images of the page. A failed save is reported.
- Logic Circuit Lab reads the expressions of its own help page: `AB + C'`, `(A+B)'`, `A ^ B` and the words and, or, not, xor. Before, the truth table was wrong without a message. An expression with an error now shows a message instead of a table.
- Graph Editor reads its own DOT export completely (labels and single nodes were lost), and DOT text with plain names and chains such as `a -- b -- c`. A text that is not a graph no longer replaces your graph.
- Data Structures Visualizer: Load brings back the saved values (before, only the kind of structure), Clear empties the structure, Random uses random values, Step back and Reset undo the operation, and a new command no longer cancels the one that still plays. A command that does not work with the structure says so.
- The CS labs (Pathfinding, Automata, Circuits, Graph Editor, CPU Lab) ask before a changed grid, machine, circuit, graph or program is replaced or closed, and bring it back after a reload. They, Sorting and the Turing Machine save and open with the normal file dialogs. A failed save or export is reported. Step back and Reset show the exact earlier state; before, Pathfinding lost its walls and the Turing Machine its tape.
- Editing an exam no longer deletes its topics, and editing a calendar event no longer deletes its description. The text fields of Calendar, Exams, Journal, Vault, Chat, Assistant, Calculator and Code Playground were always empty at the start, and Save stored the empty text.
- Code Playground asks before changed code is replaced or closed and brings it back after a reload. A saved project loads its CSS and JavaScript, Import reads it completely, Cancel in the name dialog saves nothing, an existing project is not replaced without a question, and a failed save is reported. `playground <template>` opens the template.
- Code Playground also asks before it saves over its own project if another app or window changed the files.
- Recorder, Screen Recorder, Camera and Video say when a recording, photo or screenshot cannot be saved or a file cannot be opened. Two recordings or photos in the same second are two files, with the local time in the name. Camera no longer saves an empty photo when there is no camera picture. Recorder and Video show the length of recorded files and can seek in them.
- Color Lab: “Use as OS Accent” sets the accent color, wrong text in a color field goes back to the color, and a failed save says so. Diff Viewer opens the files it is started with and typed paths, says when a file cannot be read, and keeps both texts over a reload. Hexword: Enter submits the word when a letter key has the focus, and the keyboard works on after a guess. Developer Tools: binary text with umlauts is decoded correctly.
- Paint: Redo keeps every step, New starts without the steps of the old painting, and a click with the bucket or the text tool no longer draws a line afterwards. Present: the presenter view shows the slides again, and an arrow key moves the slide show by one slide. HTTP Client sends the parameters and the Basic login, the snippets show the same request, and New Request empties the form.
- Terminal: an app that a command opens, such as `code`, stays in front, and a command that ends no longer takes the focus from the window you work in.
- Code: Ctrl+S in the editor saves the file once, not twice (two versions in Local History).
- Terminal: after a switch with the dock or Alt+Tab you can type at once. Before, the window was in front but the keys went nowhere.
- Buttons that did nothing work: the filters of Bookmarks, the number pad and the bit buttons of Calculator, the search and the tabs of Clipboard, the swap button of Converter and the entry list of Vault. Text that a dialog should start with is in its text field.
- The dialogs of Habits, Budget, Bookmarks and Vault open with their fields and save. Before, New Habit, New Account, New Transaction, New Bookmark and others showed an empty dialog, so nothing could be added. Editing an exam or a flashcard opens the dialog again.
- Password Vault: a new entry no longer overwrites the first entry in the list. Before, New Entry opened the first entry, and Save replaced it. The search keeps its focus and what you typed in the editor, one-time codes refresh, website addresses without https:// open, and Generate Password and Lock Vault in the command palette work. The strength shown for a passphrase is now the real one (21 bits, not about 130).
- Snippets: new, changed, deleted and imported snippets are stored. Before, nothing was saved, and the three samples came back after every reload. `snippet <name>` in the terminal finds a snippet, New Code Snippet makes one, and several windows show the same list.
- Typing Trainer: `typing` in the terminal and Open Typing Trainer in the command palette work. The speed counts up to the last key and no longer counts a pause, Escape also ends the pause, and Enter types the line breaks in code.
- Clock: a timer counts down, stays after a reload and reports its end. Before, the timers stood still, the New Timer button added one with fixed values and `meeting` in the Terminal ignored the cities.
- Converter: a new category shows the converted value, the OCT field works, a digit that a base does not have gives no wrong number, very small results are not rounded away, 273 K is -0.15 °C without extra digits, and `convert 100 C to F` in the Terminal uses the right units (before, centimeters to feet).
- Budget: CSV import reads quoted fields, amounts such as 1.234,56 and dates such as 05.11.26, takes back its own export and says how many transactions came in; New Transaction and Split Expenses work from the command palette and the widget; Split Expenses has a field for what each person paid; `budget add 12,50 Eating out` in the Terminal keeps the cents and the whole category. German texts are complete.
- Flashcards: the study command also works in an open window, a CSV file keeps line breaks and LaTeX, and a cloze answer may hold a colon. Before, an edit removed the tags, deleted samples came back and two quick key presses rated a card twice.
- Exam Planner: an edit keeps each tick with its topic, New exam in the command palette also works in an open window, and deleted sample exams stay deleted. Before, a new line in the topic list moved the ticks to other topics. The sample topics are English in English.
- Habits: the reminder comes at its time, the completion rate counts from the first day of a habit and no longer from a year ago, and New habit in the command palette opens the dialog.
- Bookmarks: the search field keeps its focus, the title follows the address until you type one, addresses without https:// open, and export and import keep folders, tags, dates and special characters. Before, the search lost the focus after each letter and an import put every bookmark into Imported.
- Clipboard: Copy confirms with "Copied!" (before, it caused an error), the search also finds the text of a snippet, and something copied meanwhile no longer closes the snippet dialog with the text you typed.
- Calculator: a digit after "=" or after an error starts a new calculation. Before, it was added to the old result (2+3= and then 7 gave 57). AND, OR and XOR in Programmer mode take hex numbers such as FF; before, these stopped with an error.
- Grade Tracker: deleting all modules no longer brings the samples back, the target grade that you typed is still there after a reload, and the terminal command shows its usage for an unknown word. The module simulator works again after its module was deleted, and the German texts are complete.
- Timetable: weeks A and B follow the start week from the settings, and "Next" finds a course that is up to two weeks away. The .ics export starts each course on its own weekday and week. "Open Notes" works, "Open Flashcards" goes to the deck with the name of the course, and both close the dialog. "New course" also works when the window is open. Courses before or after the hours of the grid are visible. An end time before the start time is refused. Deleted samples do not come back, and the Calendar shows a course of week A or B every second week only.
- Quiz: your own question packs can be played (before, a valid pack was reported as invalid and stopped the game), the import dialog can be closed without a pack, the time stops while a dialog is open, and the result shows your best streak instead of the last one.
- Password Vault: another entry shows at once. Before, the window decrypted every entry again on each click; until that ended, Delete removed the entry that was open before. Save pressed twice no longer stores a new entry twice.
- A double click on Save or Import in a dialog stores the entry once, in every app. Before, it was stored twice.
- Enter in a dialog with one text field no longer opens the same dialog again. Before, New Timer in Clock and others started over after you pressed Enter.
- A reminder rings once. Before, it could ring twice when an app added or changed a reminder at the same moment. A reminder that you add in a second browser tab rings on time; before, up to a minute late.
- Reminders ring in every open profile. Before, with two profiles open in two tabs, only the tab that you opened first had reminders and alarms.
- Messages that Nexus sends while it starts appear on the desktop: "Nothing will be saved", "Storage is limited", "While you were away" and the backup reminder. Before, they were only in the notification center.
- Your own theme from the theme editor survives a look at other themes in the command palette (Escape brings it back) and the high-contrast switch. Before, it was gone for good.
- Two browser tabs with the same profile no longer undo the changes of each other to AI providers and their keys, plugin permissions, muted apps, shortcuts, XP and recent files. Before, one chat message in the first tab removed a key that you had entered in the second one.
- Desktop widgets show in all open browser tabs of the profile. Before, a save in another tab removed a widget that you had just added. A widget also stays on the screen when you start Nexus in a smaller window; before, it could be outside.
- Search still finds a file after you move, rename or delete another one whose name is the start of its name. Before, deleting the folder "Plan" also removed "Plan 2.md" from the search until the next start.
- Security: a plugin can no longer create folders in places that only Nexus may change.
- Uninstalling a plugin also deletes its reminders. Before, they kept ringing, and nothing could stop them.
- Starting an app that is open already shows its window when it is minimized or on another workspace. Before, sometimes nothing happened. A second file that you open while the app still starts is opened, too.
- Blockfall, Breakout, Snake, Pong, Drifter, Glide and Invaders: Resume goes on with the game, and one key press acts once. Before, the pause screen came back at once, and one press of Space dropped every Blockfall piece.
- Breakout, Pong and Drifter: the ball breaks blocks, the paddles return the ball, and shots, asteroids and power-ups hit. Before, nothing in these games touched anything, so no level could be won.
- Pixel Runner: every level can be finished (Ascension, Double Decker and three more could not), the player stops at the edge of the level, and a finished level counts once. Before, walking off the left edge won the level, and each finish wrote about 60 scores per second.
- Grid Defense: after a wave without a loss, "Next Wave" works at once and the credits and the score are right. Before, the button stayed off until you clicked something else. A splash shot also hits every enemy in its range.
- Games stop while their window is minimized or on another desktop: Runner, Racer, Grid Defense, Bubbles, the arcade games, and the clocks of Sudoku, Minesweeper, Solitaire, Mahjong, Nonogram, Memory, Quiz and Typing. Before, they ran on. The time in Solitaire, Mahjong, Nonogram and Typing also no longer counts a pause.
- Racer: a race has 3 full laps, the best lap time is real, and a car that leaves the road can drive back. Before, the first lap counted after one frame, a car off the road stood still for good, and the penalty was larger on 120 and 144 Hz screens. The place is also right on the last part of a lap.
- Solitaire: a card goes onto a foundation that already has cards (before, the click selected the foundation instead). In Spider, a run that a deal completes counts, so the game can be won. In FreeCell, Undo no longer loses a card moved to a free cell, and only a run of alternating colors moves as one.
- Bubbles: levels 3 to 10 can be won. Before, they had colors that you never got to shoot. A tap on a touch screen shoots at the point of the tap; before, it shot in the old direction.
- Quiz: your own question packs can be played, and the help shows the format. Before, each valid pack was refused, and the running quiz broke.
- Nonogram: every grid that fits all clues wins. Before, only one of the solutions counted, also in the Cyber Sword puzzle and in more than a quarter of the random ones. A drag with the right mouse button crosses all its cells.
- Mahjong: every deal can be cleared. Before, up to a quarter of the deals (Monument) could end in tiles that no match removes.
- Chess: the computer moves after a PGN import with Black to move, and a late answer no longer lands in a new game. Undo after a mate gives you your move back. Games for two on one device no longer count as wins against the computer, and the puzzle "Rook Invasion" can be solved.
- Undo in Files goes on when one item cannot be undone, and names that item. Before, the items after it stayed as they were.
- The Clipboard app asks before it closes while the snippet editor has unsaved text, and the text is still there after a reload. Before, it was lost.
- A desktop icon keeps its position when you rename another icon to its name and that fails. Before, it moved.
- Two tabs no longer undo each other's icon positions, hidden apps, and recent items of the search and the app launcher. Before, the tab that saved last won.
- A Terminal alias with `;`, `&&` or `|` runs all its commands. Before, it ran only the first one.
- Two Terminal windows keep the aliases and the history of each other. Before, the window that saved last deleted what the other had added.
- "Test Connection" for an AI provider no longer saves or enables it, and says when an Anthropic key is wrong. Saving the form keeps extra headers and custom models.
- The lock and login screens show a message when the check of the password itself fails, and you can try again. Before, the Unlock button stayed off until a reload.
- Terminal: a file that `mv` puts into a folder in the trash comes back without trash information when you restore that folder.
- Launcher: Enter opens the match of the text you typed, also when you type fast. Before, it could open the first app of the older list.
- The achievement "Data Guardian" unlocks after a backup, and "Desktop Curator" after you add, move, remove or set up a widget. Before, neither could unlock.
- Search shows the results of an app again as soon as you turn the app on in App Center, and hides them when you turn it off. Before, both needed a reload.
- Notification center: the action buttons of a notification show only while they work. Before, they stayed after a reload and did nothing. The keyboard focus also stays in the list and on the quick tiles when they are drawn again.
- Dock and System Monitor: a refresh no longer swallows a click, and in the Dock the keyboard focus stays on its button. Before, both were lost when a window changed at that moment.
- Timetable: week A and week B change on Monday. Before, they changed on Thursday, so Monday to Wednesday showed the courses of the wrong week.
- Password Vault: the help no longer promises a CSV import and export that the app does not have.
- Habits: the dialog has a "Times per week" field. Before, a habit with this frequency was always 3x.
- Exam & Study Planner: pressing "Generate Tasks Study Plan" again adds only the missing tasks and leaves the others as they are. Before, each press doubled every task.
- Budget and Bookmarks: importing the same file again adds only the entries that are new. Before, every entry was there twice.
- Snippet Manager: choosing or adding another snippet, an import and closing the window ask before unsaved text is lost. Before, the text was gone without a word.
- Calculator: the keyboard works in the Standard and Scientific modes (Enter for "=", Escape for "C"). Before, only the buttons on the screen did.
- Grades: failed modules no longer count in the average, and the grading scale of the settings is used.
- Flashcards: "Basic & Reversed" also asks from back to front, a cloze card asks each number (c1, c2, …), "Type the Answer" has a field for the answer, and the daily limits of the settings are used. Saved cards keep their progress.
- Calendar: scrolling the week or day view with a finger no longer creates events. Before, the next tap anywhere made one event for each scroll.
- Touch: Paint, Whiteboard, Pixel Art, Mind Map, Life, Bubbles, Pathfinding, Automata, Graph Lab, the Runner editor and Photos follow the whole stroke of a finger. Before, a stroke stopped after a few pixels.
- Blockfall, Neon Pong and Void Drifter scale to their window. Before, half of the field was outside of a phone screen. All arcade games follow a turned phone or a resized window.
- On phones, the app bar stays free under the launcher and the notification center, and Home, Apps and Switcher leave them. Before, both covered it.
- A phone held sideways keeps the phone layout. Before, it got the desktop with the dock and about 250 px for a window. An app that needs more height than the screen has scrolls, so all of its controls can be reached.
- Phone: buttons in the header and tool rows of many apps (Write, Paint, Music, Beat Lab, Bookmarks, Budget, Journal and others) are no longer cut off at the right edge; the rows wrap.
- Phone: opening the Turing Machine or the event editor in the Calendar no longer moves the whole window to the left.
- Notes on a phone: the text area is no longer squeezed to nothing; the format tools and filters stay in one row that scrolls sideways.
- Calendar on a phone: the event editor uses the whole width and its date fields are no longer cut.
- Phone: side panels go below the main area in Paint, Pixel Art, Write, Present, Code, Focus, Dev Tools, Grid Defense and the CS labs, so the canvas or text keeps the full width.
- Blockfall, Breakout, Void Drifter, Grid Invaders, Neon Pong, Neon Racer, Pixel Runner and Block Pusher show on-screen keys on touch devices. Before, they needed a keyboard.
- Pixel Runner and Block Pusher show their editor tools only in the editor, and Tasks shows no empty undo bar.
- Snippet Manager: unsaved text comes back after a reload, and Delete asks first. Before, the text was lost and the snippet was gone at once.
- Budget: the CSV export can be imported again. Transfers stay transfers, and each row goes back to its account. Before, transfers counted as income, and all rows went to one account.
- Budget: accounts and monthly budgets can be edited and deleted. Before, a wrong one stayed forever.
- Flashcards: a deck can be deleted with its cards. Before, a deck stayed forever.
- Timetable: semesters can be added, edited and deleted, each with its own courses, and the details of a course list the recorded attendance. Before, there was only one semester, and nothing showed the attendance.
- Quiz Arena: an imported pack is still there after the window closes, until you delete it or load another one. Before, it was gone.
- Calculator: "^" works on a German keyboard in the Scientific mode, and Backspace deletes the last entry. Before, both keys did nothing.
- Present: Print prints every slide, one per page. Before, it printed only the slide on the screen.
- Journal: the entries in the list and under "On this day" can be reached and opened with the keyboard. Before, only the mouse could do it.
- HTTP Client: the browser asks before a reload when you have typed a request. Before, the request was gone without a word. It is not stored, because it can hold tokens.
- Tasks, Calendar, Clipboard and Flashcards ask before they delete a task, an event, a snippet or a card. Before, it was gone at once.
- Tasks: projects and saved filters can be deleted, after a question. The tasks of a deleted project move to the Inbox. The sample tasks no longer come back when everything is deleted.
- Security: a plugin asks before it runs commands of Nexus or of other apps (new permission "Commands"). Before, it could add tasks, empty the clipboard history or lock the screen without a question. Its own commands and opening an app stay free. Plugin authors: add `"commands"` to `permissions`.
- Security: a reminder of a plugin shows only while the plugin may show notifications. Before, the permission "Reminders" was enough, also after you took "Notifications" back. Plugin authors: a plugin that uses `ctx.scheduler.schedule` needs `"scheduler"` and `"notifications"` in `permissions`.
- Security: after you restore a backup, plugins ask for their permissions again. Before, a backup from somebody else could bring a plugin that already had every permission, or one that replaced a built-in app.
- Security: a plugin cannot use the command id of Nexus or of another app. Before, a plugin with the command `shell.launchApp` stopped Nexus from starting, except in Safe Mode.
- Removing a plugin stops its widgets at once, and "Also delete its data" is final. Before, a widget stayed on the desktop until the next start and could store data again.
- Security: The dialogs of a plugin say which plugin asks. Before, a plugin could show a question that looked like one from Nexus.
- Security: a Data Structures file and the high scores of a restored backup cannot run scripts. Before, HTML in them ran inside Nexus and could read everything.
- Security: the CSV exports of Budget, Flashcards and Sheets hold no formulas. A text that starts with `=`, `+`, `-` or `@` gets a `'` in front, which the import takes off again. Before, such a text from an imported file ran when you opened the export in Excel.
- Security: a backup without a password holds no AI API keys. Before, it held each key together with the key that decrypts it. After you restore such a backup, enter your AI keys again. A backup with a password still holds them. Older backups without a password: keep them as secret as the AI keys.
- Calendar: you can rename each calendar and delete all but the first one. The events of a deleted calendar move to the first one. Before, a calendar that you had added stayed forever.
- Calendar: the sample events are made only once. Before, they came back each time you opened a calendar without events.
- Tasks: the Kanban board of Today, Upcoming and Overdue shows a task from a project's own column in "To do". Before, such a task was missing from the board.
- Tasks: you can delete a section and a column that you added. The tasks stay in the project. A project without tasks shows its sections. Before, a section or a column stayed forever.
- Clipboard: the app asks before you unpin a clip that is no longer in the history. Before, its text was deleted without a question.
- Calculator: the mode, the calculation, the programmer value, the function and the statistics data stay after a reload and a change of the mode. Before, they were lost.
- Focus: "Finish / Next" logs the minutes that passed, not the full phase. The timer goes on while the window is minimized, on another workspace, or in a hidden browser tab. Before, it stopped there and the app blocker stayed on.
- Calendar, Tasks, Habits, Journal: a window that stays open past midnight shows the new day. Before, it kept yesterday as today, and a check-in or a new entry got the old date.
- Calendar: a reminder follows its event when you move, change or delete the event, and imported events remind too. Before, the old reminder still came, and each save added one more.
- Calendar: an event that repeats without an end stays in the calendar. Before, a daily event disappeared after two years, and a weekly one on chosen weekdays after four.
- Calendar: a monthly event on day 29, 30 or 31 and a yearly event on 29 February keep their day and skip the months without it, as other calendars do. Before, they moved to a wrong day for good (31 January, 3 March, 3 April).
- Calendar: a change to "all events" or "this and following" of a repeating event keeps the earlier dates, the exceptions, the interval, the weekdays and the count. Before, a save from a later date deleted all earlier ones. An occurrence that was moved to another week is also shown there.
- Calendar: a repeating event reminds you of each date, also when the Calendar window is closed (Nexus must be open), and skips deleted dates. Before, only the next date had a reminder. A new import of an event without a reminder removes the old one, and a change right at the start of Calendar no longer stops it.
- Calendar: an event can end at midnight or on the next day. Before, an event that you made or dragged to the end of the day got the end 24:00 or an end before its start, and a save then set it to 10:00. An event over midnight is shown on both days, a click on the lower edge no longer changes the event, and in the form the end moves together with the start.
- Calendar: the import of .ics files puts a changed date into its series (before, it replaced the whole series), converts other time zones, and reads the length of events and reminders, "every second Tuesday" and the last day of a series correctly. Events with a damaged date are left out instead of set to today, a second import adds nothing twice and keeps the calendar, and a file that is no calendar is reported.
- Calendar: Export .ics writes changed dates of a series, the calendar of each event and what other calendars require, so that a later import gives the same events. It no longer downloads the file after you cancelled the save dialog, and a failed save is reported.
- Calendar: you can reach each event in the day, week, month and agenda views with Tab and open it with Enter. After you save or close it, the focus is on the event again.
- Popovers and menus: Shift+Tab right after opening stays inside, Arrow Up starts at the last entry, and a closed submenu gives the focus back to its entry. Before, the keyboard went to the page behind.
- Launcher categories, the workspace buttons in the top bar and the tour keep the keyboard focus after a press. Before, it was lost each time.
- Overview and window switcher: the keyboard focus stays when a window is closed or the workspace changes, and a screen reader reads the chosen window. Before, the focus was lost and the switcher was silent.
- Lock screen: the keyboard focus stays on it, also after five wrong PINs, and goes back to where it was after unlocking. Before, Shift+Tab could reach the desktop behind it.
- Settings: the keyboard focus stays on the option, button or shortcut that was used. Before, it was lost or jumped after each change.
- Settings: the AI provider form keeps the focus, closes with Escape and has a name on each field, and all switches have a name. Before, Tab left the form and a screen reader read unnamed fields.
- Command palette: the chosen result scrolls fully into view, and "Nothing found" is announced. Before, the choice moved out of view in long lists.
- Lock screen and shortcuts overlay: text has enough contrast in light themes, the desktop behind the lock is blurred again, and a wrong PIN does not shake with reduced motion.
- Desktop: the icon keeps the keyboard focus after a rename and gets it when you tab back to the desktop. Before, no icon showed the focus.
- Calendar in the top bar: a screen reader reads the days as text. Before, it announced a table without rows.
- Sudoku: a hint is right also when the board has a wrong entry: it shows that entry first, with the right number. Before, the hint for another cell could be wrong. Apply Solution enters the number also while Notes is on.
- Block Pusher: Export writes the player and the boxes of a level. Before, a level that you played came out without them. A level without a player, a box or enough goals is no longer exported, imported or called solvable; you get a message. The editor moves the player instead of adding a second one, and keeps your drawing when you leave it. The first row of an imported level keeps its spaces.
- Reaction Trainer: Visual Memory goes on after level 23, with a larger grid. Before, the whole page froze. A wrong round costs one life, also when you click more than one wrong cell.
- Ultimate Tic-Tac-Toe: Hard looks at your best answer before it moves. Before, it played the same moves as Medium.
- Match-3: when no swap can make a match, you get new gems and a message, and a level never starts like that. Before, the level could not go on. Score and moves stay.
- Games: a gamepad controls only the game in the active window. Before, all open games and the Arcade hub behind them reacted to the same button.
- Nonogram: the error penalty counts a fill only when no solution is left with it. Before, puzzles with more than one solution punished right cells.
- Games: Match-3, Solitaire (all variants), Mahjong and the Minesweeper buttons fit the width of a phone. Before, you had to scroll sideways, and the first columns of a wide Minesweeper board could not be reached.
- Battleships and Nonogram: larger cells on a phone. Before, a cell was only 15 to 23 pixels wide and hard to hit with a finger.
- Nonogram and the Breakout level editor: a finger can draw over several cells, and the Breakout editor fits a phone. In Nonogram, a drag gives all its cells the same state. Before, it cleared cells that were already filled.
- Reaction Trainer: the buttons and the answer field in the tests react to a click or a tap, and the Choice test shows arrow keys on a touch screen. Before, a false start in the Classic test could not be continued.
- Mahjong: the right wing of the Turtle layout lies next to the board. Before, one of its tiles covered half of two other tiles.
- Notes with thousands of notes reacts at once to a click, a filter and the search. Before, each click and key drew every note of the list again (with 2,000 notes: 0.15 seconds, on a slow computer over half a second). The list now loads more notes while you scroll.
- Budget with thousands of transactions opens and changes the account without a pause. Before, each click built the row of every transaction again. The table now loads more rows while you scroll.
- Paint no longer stops three times per stroke on a large photo, and the undo steps no longer fill the memory (about 25 MB per stroke with a 12-megapixel photo).
- Locking the screen pauses the apps, as a hidden browser tab does. Before, a running game went on behind the lock screen: the time ran out and races were lost.
- Glide, Invaders, Blockfall, Pong and Drifter leave the memory when their window closes. Before, each closed game stayed until the next reload.
- Chat no longer loads its conversations several times when you change the AI provider, and a closed Chat window leaves the memory.
- Notes opens about three times faster with thousands of notes.
- Themes: a preview in the command palette saves nothing, so your custom theme survives a quick Escape or a reload. Before, it could be lost, and this setting is its only copy. A built-in theme now also replaces a custom theme when it was the one chosen before it; that did nothing.
- Settings: when a setting changes twice in quick succession, the last change wins. Before, Escape right after a live preview (accent color, font size, wallpaper) could keep the previewed value.
- Terminal: `cal-events add` sets the reminder of the new event at once. Before, there was none until you saved the event in Calendar.
- Tasks: `tasks done` in the Terminal, the desktop widget and the board's Done column make the next recurring task and update the reminder, as the check box does. `tasks done` without an id, or with an id that fits several tasks, changes nothing; before, it completed the first task it found. `tasks add` sets the reminder and uses the @project. The widget no longer hides your tasks from Focus and Calendar.
- AI: an event that the assistant creates is in the Calendar, with its length and reminder; without a time it lasts all day. Before, the assistant said "created" and nothing was saved.
- Focus: the assistant and `focus start` in the Terminal start the timer, also if Focus is already open, and the assistant's session has the length that you asked for. Before, the timer of an open window did not start, and a session from the assistant never did.
- AI: flashcards that the assistant creates are in Flashcards, in the deck with that name, also in an open window. Before, the assistant said "created" and nothing was saved.
- AI: the assistant writes, extends and finds notes in the folder of the Notes app, "Index Notes" reads that folder, and today's tasks are the open ones that are due. Before, new notes did not appear in Notes, the search and the index found none, and the assistant always said that there are no tasks.
- AI: the assistant shows a tool as done only if it worked. Wrong or missing arguments (such as the date "tomorrow"), an unknown app and a refused action are shown as such, each tool call has its own card, a double click runs it once, and theme and wallpaper really change. Before, a failed action got the green check. `wallpaper` in the Terminal refuses names that do not exist.
- Battleships: the button in a battle is called "New Game" and asks before it ends the battle. Before, it was called "Randomize Fleet" and ended the battle at once.
- Games: the buttons behind the pause menu do not react to the keyboard. Before, Hint, Shuffle and New Deal of Mahjong worked while the game was paused. The Mahjong message after a shuffle is also in German.
- Sudoku: H opens one hint, and Close or Escape closes it without the solution. Escape also closes the pause menu of Sudoku and Minesweeper. Before, H and Escape put more and more dialogs on top, and a hint had only "Apply Solution".
- Ultimate Tic-Tac-Toe: New Game directly after the last move starts a clean game. Before, the result of the old game came up over the new one.
- Match-3: a restart or a new level directly after a swap starts with a clean board. Before, the old swap changed two gems of the new board, or it scored points there.
- Chess puzzles, Solitaire, Breakout, Neon Pong and 2048: a timer of the old game no longer changes the new one.
- Nonogram and Reaction Trainer work with the keyboard: in Nonogram the arrow keys move between the cells and Enter or Space fills or crosses one; the Reaction cards start with Enter, and the Classic test takes Space or Enter.
- Breakout level editor and Reaction Trainer: all texts are in English and German. Before, the editor, the tests and the ratings were in English only.
- Neon Racer and Pixel Runner let go of a key that you release while the game is paused, and Grid Defense keeps the chosen speed after a restart.
- Games in German are German everywhere: the pause and result dialogs, the texts on the game screen, the toolbar of Typing Trainer, and the import and export of Pixel Runner. Before, many of them were in English.
- Restart in the pause menu of Blockfall, Drifter and Pong starts a new game that runs. Before, the new game stood still.
- Memory and the Breakout level editor work with the keyboard: Tab reaches each card and cell, Enter or Space turns or paints it, and the arrow keys move in the editor.
- While the pause menu or the result of a game is open, Tab and the keys no longer reach the game behind it. Before, Tab in Sudoku reached the buttons behind the pause menu.
- Reaction Trainer: a test stops when you close its window. Before, its timers and sounds went on. Clicks after the last target no longer save the score again.
- Chess puzzles: Undo takes back your move and the reply, and the puzzle can still be solved. Before, it took back only the reply, and every move after it counted as wrong. Undo right after a move or after the solution no longer lets the puzzle play on by itself, and you cannot move the black pieces.
- 2048 shows its end in the same dialog as the other games, and Undo no longer reopens a finished game. Before, each new end saved the score again.
- Every app asks in a Nexus dialog. Before, 2048, Breakout, Habits, Journal, Budget, Bookmarks, Vault, Code, Write, Whiteboard, Paint and some CS labs used the plain dialogs of the browser.
- Connect Four saves a win also when you close the window or start a new game before the result shows. Before, that win was lost.
- Checkers and Solitaire count a finished game once. Before, Undo in the moment after the end let you finish it, and save its score, again.
- Blockfall: a hard drop that completes a line places the piece once, and the end of a Sprint is saved once and says that you won. Before, it said "Game over".
- Invaders and Glide: one pause menu opens, and none after the end. A game of Invaders is saved once, and a new one starts with its first speed and direction.
- Breakout: a ball lost after the level is won costs no life, and the power-up Slow Ball keeps the direction of the ball.
- An app that is already open now does what you asked for: New calendar event, New task and New file from the command palette or a shortcut, "Focus" on a task in Tasks, and `music scan` in the Terminal. Before, its window only came to the front. Unsaved text in Edit and Notes stays.
- Calendar: a reload no longer creates another event after New calendar event. Before, each reload added one when Calendar had been started that way.
- Commands that did nothing work: Open for 2048, Arcade, Blockfall, Breakout, Drifter, Memory, Minesweeper, Pong, Reaction Trainer, Snake and Sudoku in the command palette and in the Terminal, New spreadsheet, Start Slideshow, Panic in Synth, Play / Stop Beat in Beat Lab, and Play / Pause, Next track and the previous track in Music.
- Terminal: `beatlab`, `mindmap`, `music`, `photos`, `pixelart`, `sheets`, `synth`, `whiteboard` and `write` start their app, with the file you name. Before, they only showed an error.
- Terminal: `code` and `photos` say so when the file or folder does not exist. Before, `code` said "Opened".
- The Mini Player widget of Music shows the song and its buttons, and a click opens Music. Before, it could not start.
- Tasks: an overdue recurring task gets its next date after today. Before, the next date could also lie in the past. A monthly task on the 31st goes to the last day of a short month and then back to the 31st. Before, it went to the 1st, 2nd or 3rd of the month after.
- Tasks: a finished task that you drop on Done again keeps the time when you finished it, which the statistics use.
- The AI assistant: text that it adds to a note also changes the date of the note, so the note is on top of "last changed".
- The AI assistant accepts a number that the model sends as text, for example a duration of "90". Before, it refused the action.
- The AI assistant can use its tools with Claude models: notes, tasks, events and more. Before, only OpenAI-compatible servers and Ollama could, and Claude models got a temperature setting that they refuse. An error in the middle of an answer is shown.
- Chat tells the model what became of the actions it proposed (done, failed, denied or still open). Before, the model saw an empty message.
- AI settings: the Anthropic provider starts with a current Claude model. Before, it named models that Anthropic has switched off.
- Terminal: `curl` sends the method (`-X`), the headers (`-H`) and the data (`-d`) that you type, and says so when it does not know an option. Before, it left them out without a word and could even take the data for the address.
- HTTP Client and `curl`: an address without http:// or https://, or with a variable that has no value, is an error. Before, the start page of Nexus came back as the answer.
- Assistant: when an OpenAI-compatible server or Ollama reports an error in the middle of an answer, you see the error; before, the answer only looked complete. Several actions that Ollama asks for in one answer all arrive; before, only the last one did.
- Terminal: a word that a command does not know is an error. Before, `tasks delete x`, `notes delete x`, `focus stop` and others printed their list as if it had worked, `graph mst` and `turing add` ran something else, and `convert 1,5 km to m` converted 1 km. The usage texts name what really exists. `touch -x`, `tree -L abc`, `history abc`, `uuid -v9` and `cslab open` with an unknown app are errors too.
- Chat, Assistant and the `ai` command say so when the AI server sends an empty answer. Before, they showed nothing.
- Chat: a chat from before you changed the AI provider uses a model of the new provider.
- The desktop icons, the top bar, the notification center, App Center, Focus and the Launcher, Tasks, Focus, Budget and Timetable widgets no longer lose a click. Before, a click did nothing, or a drag stopped, when that part of the screen was redrawn while the mouse button was down.
- Top bar: while a Focus timer runs, the app name keeps the keyboard focus. Before, it lost it every second.
- Focus: Pause or Skip that is pressed while the phase ends does not start or skip the next phase.
- Desktop: a new file goes to a free place. Before, it could push an icon away from its place.
- Security: a password for a note also encrypts the text that another window or a closed browser tab kept for that note. Before, that text stayed readable in the storage, and Notes wrote it into a readable copy at the next start.
- Notes: a note that gets a password in another browser tab asks for it here, too. Before, its text stayed on the screen, and what you typed there was lost without a word.
- Games: two games that end at the same moment in two browser tabs both keep their score and both count in the statistics. Before, the later one replaced the entry of the other.
- Minesweeper works with the keyboard: Tab goes to the field, the arrow keys move, Enter or Space digs, F sets a flag. Screen readers get a name for every tile, in English and German.
- Minesweeper: a lost game no longer adds a score of 0 to the leaderboard, the result of a win shows the XP that you really get, and the face stops looking surprised after each click.
- Desktop icons: a click inside the name field no longer ends the rename. The keyboard stays on the desktop after you delete a file, when another tab changes the files and when the window size changes. An icon outside a smaller window moves into view and goes back to its place in a large one. A drag that the system interrupts puts the icon back.
- The Pomodoro, Calendar and Habits widgets and the launcher keep the keyboard on the button you use. Before, it was lost at every redraw.
- The Clock, Calendar and Countdown widgets, the calendar in the top bar and the lock screen follow the region in Settings. Before, some of them followed the language only.
- After a change of the language, the names of the top bar buttons change too. The music buttons in the notification center have names for screen readers.
- Launcher: an app that you remove from the dock leaves the "Pinned" list at once.
- Menus and popovers stay inside the window: the calendar in the top bar was cut off at the right edge. In the notification center, the time of a notification without text no longer sticks to its title.
- On phones, a new window gets the keyboard. Before, a screen reader or a connected keyboard stayed on the app bar.
- Sheets: a finger selects a range (drag from the selected cell) and fills cells (drag the handle at its corner, which is bigger on phones). Everywhere else a finger scrolls as before.
- Data Structures, Automata, Graph Lab, Circuits, Pathfinding, Sorting, Turing Machine and CS Lab: the buttons are big enough for a finger on phones. On a small phone the app scrolls, so the drawing keeps its room, and the tools of Circuits no longer cover the circuit.
- Profile, Arcade, Budget and Color Lab no longer scroll sideways on phones.
- On phones, nothing is cut any more in the text of Screen Recorder, the keyboard of Typing Trainer, the tool rows of Camera, Files, Photos, Code and Playground, the units of the converter, the text of the System Monitor, the controls and keys of Synth, the list of Voice Recorder, the menu of Reaction Trainer, the board of Chess, the help line of 2048 and the all-day events of Calendar.
- German: many buttons, hints, messages and built-in names that were still English are now German: the steps and prompts of the study labs, the AI, office, media and developer apps, Terminal errors, and the level names of the games.
- Pixel Art: the Export window shows its options again (it was empty). Photos no longer shows "null" in the details of a photo, Music names the playlist it is about to delete, Code finishes when you run an empty JavaScript file, and the event form of Calendar no longer shows the word "null".
- Notes: the Templates, Import and Export buttons open their menus again (nothing happened before). The theme editor in Settings shows its status line again instead of "[object HTMLParagraphElement]".
- XP, achievements and statistics earned in two browser tabs at the same time all count, and an achievement gives its XP once. Before, one tab overwrote what the other had earned.
- The statistic "bestScore" in Profile is the best score. Before, every new record was added to the old one, so the number was far too high. Numbers that are already stored are corrected at the next start. Reaction Trainer counts only its memory tests here, as the other tests measure a time.
- Arcade Hub shows the best score and the number of games played of every game. Before, both were always 0. The numbers, the level and the achievements also change while the Hub stays open, and the Hub and Profile show at once what you earn in another browser tab.
- Arcade Hub favorites, the topics you tick in CS Lab and the daily card count of Flashcards are kept when the app is open in two windows or browser tabs. Before, the second one overwrote the first with its old copy.
- Search keeps what every browser tab learned from the results you pick, and "forget" in one tab also counts for the others.
- Sheets: a formula with `;` between the values, such as `=SUM(A1;B1)`, works. Before, it stopped the whole browser tab, and so did every sign that a formula does not know.
- Sheets: `IF`, `AND`, comparisons, `COUNTIF`, `SUMIF`, `VLOOKUP`, `XLOOKUP` and `MATCH` read typed numbers as numbers, and empty cells in a range do not move the rows. Before, `=A1>A2` was false for 10 and 9, and a search for a number found nothing.
- Sheets: a formula shows the new result when a cell it uses is emptied, after a CSV import and after a sort. Before, it could keep the old result.
- Sheets: a CSV file with `;` between the fields and a decimal comma, as German programs write it, now opens in the right columns with real numbers.
- Sheets: a CSV file with more than 1000 rows or 52 columns shows all of them, and empty rows stay.
- Sheets: a CSV export and a copy keep the full number. Before, 0.123456789 became 0.1235.
- Sheets: sorting puts empty cells last, and a sorted formula still uses the cells of its own row.
- Sheets: typing on a selected cell starts the edit, a double click opens a cell at the first try, and Tab and Enter go to the next cell.
- Sheets: text in the formula bar is kept when you click another cell, and Escape in a cell drops the edit instead of saving it.
- Sheets: Ctrl+Z and Ctrl+Y work. Clear, fill, bold, align and number format change all selected cells and are one undo step.
- Sheets: fill down makes the right formulas when several rows are selected, and the small fill square can be caught with the mouse.
- Sheets: the arrow keys keep the active cell in view, the column and row names stay visible when you scroll, and the table follows the size of the window.
- Sheets: a CSV file that is not UTF-8 opens with the right umlauts, and a file that is no table gives a message.
- Sheets: `=A1&"-"&B1` and other formulas with a sign in quotes work, and so does a number such as 1e5. `=1.2.3` is an error now.
- Sheets: a running balance over thousands of rows no longer stops the calculation.
- Sheets: a big sheet opens faster, and Sheets, Whiteboard and Mind Map draw only once when they open.
- Sheets: a circle of formulas shows #REF! in all its cells at once, and a total shows the error of a cell instead of leaving the cell out.
- Sheets: ROUND rounds a half away from zero, so that 1.005 gives 1.01 and -2.5 gives -3. DAY, MONTH and YEAR read dates such as 31.12.2026.
- Synth: the Gain sliders of the oscillators work. A noise sound stops completely after the key is released.
- Synth: the computer keyboard still plays after you use a slider or a list. A note no longer sounds for ever when you switch the arpeggiator or go to another window while a key is down.
- Synth: a preset file keeps Delay Mix and Reverb Mix.
- Beat Lab: swing no longer makes the beat slower. It now sounds the same as the exported WAV file.
- Synth and Beat Lab: Save writes the file you opened or saved before, not a new file each time. Unsaved work is still there after a reload, and the app asks before it closes.
- Voice Recorder: Trim saves the part you choose as a new WAV file. Bookmarks are saved, and a click on one goes to that time. "Download WAV" gives a real WAV file.
- Voice Recorder: Download and Trim use the selected recording also after you make a new one. The recorder writes the length into the file. The clock is right when the tab is in the background; also in Screen Recorder.
- Voice Recorder: a recording that you start directly after another one no longer mixes its sound and bookmarks with the first one.
- Voice Recorder: the list shows the right length, also when you start the next recording at once. Before, it could show the length of the next one, or none.
- Camera stops the microphone when you leave Video, even if permission arrives later. The controls follow a language change while the window is open.
- Camera: asks for the microphone only when you record a video. The preview no longer plays your own sound; also in Screen Recorder.
- Camera: a recorded video has the filter you see, "Neon Edges" works, the list shows the camera in use, and a second click during the countdown takes no second photo.
- Camera: messages about a blocked or missing camera are in your language, and the shutter button tries to start the camera again. A QR code is shown once, and the app says when the browser cannot scan codes.
- Screen Recorder: says when the microphone cannot be used or the recording cannot start.
- Screen Recorder: a recording that you start directly after another one no longer mixes its data with the first one.
- Voice Recorder, Screen Recorder: two recordings that are saved at the same moment are two files. Before, the second one could replace the first.
- Paint: Ctrl+Z, Ctrl+Y and the tool keys from the tooltips work. Undo keeps the active layer.
- Paint: a stroke that leaves the picture no longer draws a line along its edge. You can scroll to every
  corner of an enlarged picture.
- Paint: blur works in both directions, transparent parts become white in a JPEG file, "Save As" keeps
  umlauts in the file name, and a failed export shows a message.
- Photos: "Save Copy" and "Overwrite" keep the file format (PNG and WebP files got JPEG data), a second copy
  no longer replaces the first, and a failed save shows a message. Closing with unsaved edits asks first.
- Photos: Next, Previous and the slideshow follow the order and the filter of the gallery. Names sort from
  A to Z, dates are the dates of the files, and an imported photo stays a favorite after a restart.
- Photos: an arrow or a text no longer applies the brightness twice, and its size fits large photos.
  Drawing may end beside the picture.
- Photos: a damaged picture shows a message, and camera data is also found behind XMP data.
- Pixel Art: "Export" opened an empty window, so no picture could be exported. It works again, and the file
  gets the name of the sprite file.
- Pixel Art: Undo also restores the grid size and the palette. After "New" you can draw at once, also when a
  later frame was open. A smaller palette no longer makes pixels disappear.
- Pixel Art: a pencil stroke that leaves the picture no longer draws a line along its edge, and shortcuts such
  as Ctrl+C no longer change the tool.
- Music: your songs are in the list again after a reload. An imported song is there once, stays a favourite,
  and every song shows its length. The example song without sound is gone.
- Music: a damaged song shows a message and the next one plays. If no song can be played, Music stops. Before,
  it tried again without end.
- Music: shuffle plays every song once, the equalizer also works when you set it before the first song, and
  the lyrics view changes with the song.
- Music: reads Opus files, Ogg files with a cover, German lyrics, lyrics without times and `.lrc` files next to
  the song. It shows the artist of the song instead of the album artist.
- Video: a damaged video shows a message instead of a black window. Play asks for a video when there is none.
- Video: subtitles with old German encoding, names and formatting marks are shown correctly, also two at the
  same time. A file without subtitles gives a message. Subtitles and the A-B loop end with the video, the
  chosen speed stays. The small preview above the time line shows the right moment.
- Camera: a camera that gives no picture gets a message when you press the shutter button.
- Color Laboratory: your color and palette are still there after a reload, and a HEX value without # is read.
- Color Laboratory: "Extract from Image" opens SVG pictures, shows the picture without distortion and lists
  every color once. A message tells you when copying is not possible.
- Notes: a password for a note keeps a text of a closed window that already had a password. It opens with its old password. Before, that text was lost.
- Clipboard: a pin or a snippet that you add or remove in one window also changes in a second Clipboard window. Before, it changed only after the next copy.
- HTTP Client: after a request, a line names the headers that the browser did not send, such as `Cookie` and `Host`. Before, they were missing without a word.
- Focus: the list of apps to block no longer offers "Browser", which does not exist.
- Clock: the stopwatch keeps its time and its laps over a reload, and a running one goes on. Before, it started again at zero.
- Timetable: the .ics export breaks long lines as the standard asks for, as Calendar does.
- Timetable: a course that is hours or days away shows "in 4 days 9 h". Before, it said "in 6,329 min".
- Write: a Markdown file keeps nested lists, list numbers, code languages, table alignment, link titles, line breaks in table cells and characters with a backslash when you save it. Before, a save flattened or lost them.
- Write: a Markdown file keeps its front matter. Before, the lines between the first two `---` became a heading, also in the file.
- Write: Undo and Redo also work for typed, pasted and deleted text and for ticked boxes. Before, Ctrl+Z did nothing after typing, and after a format command it also threw away all text typed since then.
- Write: the boxes of a task list in a Markdown file can be ticked. Before, they were locked.
- Write: Replace puts in exactly the text you typed and goes on to the next place. Before, `$&` or `$1` became other text, a space at the start or end was ignored, Replace started from the top each time, and after an edit it could change the wrong place.
- Write: Ctrl+S, Ctrl+F and Ctrl+Z also work when a button or the title has the focus. Before, they worked only with the caret in the page.
- Write: umlauts and emoji in an exported or newly saved HTML file are correct in a browser. Before, the file did not name its charset.
- Write, Whiteboard, Mind Map: Open… shows the file dialog. Before, you had to type the path of the file.
- Write, Whiteboard, Mind Map, Present: a window follows its file. A rename of the file or its folder keeps the connection, a change from another window appears, and Save asks before it replaces such a change. Before, the older window silently replaced the newer text, and a renamed file came back under its old name.
- Write, Whiteboard, Mind Map, Present: unsaved work that comes back after a reload asks before it replaces a file that was changed meanwhile. Before, the first save overwrote the newer file without a question. A reload after a save shows the saved file, not the older unsaved copy, and a file that could not be opened no longer makes the window forget its own file.
- Paint: a window follows its file. A rename of the file or its folder keeps the connection, a change from another window appears, and Save asks before it replaces such a change, also after a reload. Before, two windows with the same file overwrote each other without a question, and the next save after a rename brought the old file back.
- Sheets, Pixel Art: a window follows its file like Write and Paint: renames, changes from another window, and a question before Save replaces such a change. Before, two windows with the same file overwrote each other without a question.
- Beat Lab, Synth: a window follows its file like Write and Paint: renames, changes from another window, and a question before Save replaces such a change, also after a reload. A sound that you change during a save stays unsaved. Before, two windows with the same file overwrote each other without a question.
- Breakout: the level editor asks before a level replaces a saved one that it does not show. Before, Save from an empty editor or a second window overwrote your level.
- Sorting, Pathfinding, Automata, Data Structures, Turing Machine, Circuits, Graph Editor and CPU Lab: a picture export gets a free name. Before, it replaced a picture with the same name in Pictures.
- Code: each tab follows its file like Write and Paint: renames, also of a folder above it, changes from another window, and a question before Save replaces such a change, also after a reload. The text of a deleted file counts as unsaved. Before, Save overwrote the other version, and after a rename it wrote a second file with the old name.
- Code: after an update, the first Save of text that an earlier version kept unsaved asks about a change by another window only when there was one.
- Edit: Save asks before it replaces a file that was changed somewhere else. Before, it overwrote the other version while the notice about it was visible.
- Notes: an AI answer or a pasted image goes into the note it was made for, also when you opened or renamed a note meanwhile. Before, it went into the note that was open when it was ready, and Fix Grammar replaced the whole text of that note. Fix Grammar also no longer drops text that you typed while it worked.
- Write: saving a text file from Windows keeps its lines. Before, each line got an empty line after it.
- Write: the lists for page size, orientation, margins and font show the values of the document after New, Open and a template. Before, they kept the values of the document before.
- Write: a click in the outline goes to the right heading. Before, headings with the same text all went to the first one, and an id such as `1-intro` did nothing.
- Write, Whiteboard, Mind Map: the suggested file name keeps umlauts and other letters. Before, “Grüße” became `gr__e`.
- Write: Print gives only the document, in black, with its page size, orientation and margins. Before, the paper showed the desktop with its windows and the dock, and light themes printed light text.
- Notes: the front matter of an imported note (title, aliases and other fields), tags with a comma, and text between two rules stay in the note. Before, the first save deleted them.
- Notes: undo stays in the note that is open. Before, undo after a change of note put the text of the other note into it and saved that.
- Notes: a note with Windows line ends is not saved when it is only opened.
- Notes: when Files or another window renames, moves or deletes a note or its folder, the open note follows. Before, the note showed twice and the next save brought the old one back.
- Notes: the sidebar no longer shows the word "null" when no note has a tag.
- Notes: the menus Templates, Import and Export open again. Before, a click on them did nothing.
- Notes: pictures in a note show in the preview. Before, only an empty place showed.
- Notes: import takes .markdown and .MD files, old Windows text with umlauts, and the images of a folder. Before, such notes did not show, umlauts were lost and images were missing.
- Notes: Print gives only the note, in black. Before, the paper showed the desktop with its windows and the dock.
- Edit: a line end that you change and change back is no longer an unsaved change, and after a reload Edit does not say that the file changed.
- Edit: an open file follows when you rename or delete the folder it is in. Before, Save failed because the old folder was gone.
- Edit: old Windows text dropped from the computer keeps its umlauts, and a picture dropped there gives a message. Before, both opened as damaged text.
- Diff: large files and long lines are compared in a moment. Before, the page stood still for many seconds, or ran out of memory.
- Diff: a changed word with umlauts is marked as one word, not in pieces.
- Diff: an exported patch can be applied with `git apply` and `patch`. Before, it had one line too many at the end of the file.
- Diff: the split view shows the lines of a changed block side by side. Before, only one line of the block had its partner next to it.
- Diff: old Windows text files (no UTF-8) show their umlauts. Before, two different umlauts counted as equal.
- Mind Map: a Markdown file keeps its text when you open and save it. Before, headings, paragraphs and code were lost, lists with tabs became flat, and notes changed with each save.
- Mind Map: Undo also takes back a title and a layout, Ctrl+Shift+Z brings a step back, and after Undo you can add topics again. The layout list shows the layout of the map that you open.
- Mind Map: the SVG of an org chart connects the topics as the screen does.
- Mind Map: the radial layout shows all levels. Before, the third level and deeper were missing, also in the exported picture.
- Mind Map: a long topic stays inside its box. Before, white text ran out of the box over the light page.
- Whiteboard: a moved element is an unsaved change that Undo takes back. Before, the move was lost when you closed the window, without a question. Undo no longer changes the title or the view.
- Whiteboard: a new color or width for the pen no longer changes the stroke that you drew before.
- Whiteboard: hold Space and drag to move the view, as the help says. Ctrl+Shift+Z brings a step back, and Ctrl+A, Ctrl+P and others no longer change the tool.
- Whiteboard: a click on a zoom button no longer draws below it. In Whiteboard and Mind Map a drag also ends when you let go outside the window.
- Whiteboard: a click with the pen makes a dot. Before, it made an invisible element that nothing could remove.
- Whiteboard: long text is complete in an exported picture, and you can click it anywhere to select it. Before, only the first 100 pixels counted.
- Whiteboard: long text on a sticky note goes on in the next line. Before, it was pressed into one line that nobody could read.
- Whiteboard: in an SVG the highlighter lets the text below it through, and the head of an arrow has the color of its line.
- Present: a slide with a code block stays one slide, also with `---`, `#` or `Note:` in the code; the front matter of a Markdown file is no slide, and text after a note stays on the slide in a Windows file. Before, the code was cut into two slides and lines of it went to the speaker notes.
- Whiteboard and Mind Map: the drawing area fills the window after you make the window larger. Before, it kept its first size, with an empty strip that took no clicks.
- Present: the presenter view shows the current and the next slide, fits its window, and follows the arrow keys, Page Up/Down and Space. Before, the slides were empty, the right side was cut off, and the keys did nothing (Space reset the timer).
- Present: Export HTML contains the last words you typed. Before, text typed just before the export was missing in the file.
- Present: the number of slides above the text is right after you open a file, and a new presentation starts at slide 1. Before, it showed “5 slides” for every file, and New stayed at the slide number of the old presentation.
- Present: Ctrl+P prints, and you can use the theme list and the buttons with the keyboard. Before, Ctrl+P opened the presenter view, Ctrl+F started the slide show, and the arrow keys and Space changed the slide instead.
- Present: the preview shows the slide in its true shape (16:9 or 4:3). Before, a small window made it narrow, so that lines broke in other places than in the slide show.
- PDF Tools: photos keep their shape on an A4 or Letter page. Before, each photo was stretched to fill the page.
- PDF Tools: a PDF you drop from your computer opens in the viewer. Before, the app said that the file was damaged.
- PDF Tools: Print next to the pages prints the pages, and says when there is nothing to print. Before, it printed an empty sheet.
- PDF Tools: Add Images takes several images at once. Before, you had to open the dialog again for each image.
- Files: a search typed right after you opened a folder shows its results as results. Before, on a slow computer, Files treated them as a folder: the status said "2 items" and Paste was on offer.
- A short press of Mod+/ keeps the list of shortcuts open, also on a busy computer. Before, the list could close at once.
- Music: a new playlist takes songs: the plus button of a song puts it into a playlist or takes it out again.
  The built-in favorites can no longer be deleted.
- Music, Photos, Video: playlists, favorites and the positions of videos that you change in another window
  stay. Before, the last window that saved replaced them.
- Voice Recorder: a reload or a closed browser tab no longer loses a running recording. At the next start of
  Voice Recorder it is in the list, with its bookmarks; at most the last 2 seconds are missing.
- Voice Recorder: a recording keeps its bookmarks when you rename or move it in Files. Before, they were lost.
- A reminder that you cancel in one tab no longer comes back when another tab fires reminders at that moment.
- Clearing the document index of the AI Assistant now counts in all tabs. Before, another tab still searched
  the old index and could write it back.
- A plugin that you uninstall in one tab also goes away in the other tabs, and they no longer write it back.
- Beat Lab asks before a preset replaces a pattern of yours that is not saved.
- Exam Planner, Timetable and Grade Tracker follow changes from another window. Before, the next tick or save
  wrote the old exam, semester, course or module back.
- Snippets shows the open snippet as another window saved it, when you have no unsaved text. Before, the next
  save wrote the old text back.
- Bookmarks, Exam Planner, Grade Tracker, Timetable, Habits, Budget, Snippets, Vault and Flashcards: Save in
  an open form writes only the fields that you changed. Before, it also wrote old values over changes from another window.
- The same apps and Tasks: an entry that you delete in another window stays deleted. When you save its open form, a
  message says so, and your text stays there to copy. Before, the entry came back.
- Flashcards: a rating or its undo keeps the text that another window saved, and a deleted card stays deleted.
- Tasks: a change in the details of a task writes only the field that you changed. Before, a change that another
  window made at the same moment was lost.
- Bookmarks, Exam Planner, Grade Tracker, Timetable, Habits and Budget: a reload keeps the text in an open
  form, and the form opens again. Before, the text was lost.
- Edit keeps the byte order mark and the line end of every line that you did not change. Before, a save removed the mark and gave all lines the same end, so the file changed in places nobody edited.
- Diff: two texts that differ only in their line ends (Windows and Unix) no longer show every line as changed; a note says that the line ends differ. The exported patch names the two files. Before, it always said `file.txt`.
- Notes: a rename that fails says so and shows the old title again; before, it failed without a word. Tags in brackets over several lines are read; before, the whole front matter was shown as text. The HTML export contains the pictures of the note.
- Present shows pictures that lie next to the presentation, also in the HTML export, and tables have lines. Before, such pictures stayed empty.
- Mind Map shows the note of the selected topic, and marks the topics that have one. A note in a file was kept but never shown.
- Whiteboard no longer keeps a drawn shape selected, so the next key does not change or delete it. A sticky note grows with its text.
- PDF Tools stores the pictures of unsaved pages once, and no longer in the session, which is written on every window change.
- Write asks before a save or export as Markdown drops colors, alignment or comments. The entries of the table of contents go to their headings. Find and Replace also find text that is only partly bold, colored or linked.
- Sheets: copied cells paste their formulas, and the references move with them. After a cut they stay the same. Before,
  only the values were pasted.
- Sheets: COUNTIF, SUMIF and AVERAGEIF know the wildcards `*` and `?` (`~*` is the sign itself). `">5"` counts no texts
  any more, and an error in a cell that SUMIF or AVERAGEIF needs is shown instead of left out.
- Sheets: a range on a sheet with a space in its name (`'My data'!A1:A9`) uses all its cells. Before, only the first cell
  counted. Half a range such as `A1:B` is an error, and a text such as `#1` is none.
- Sheets: a new sheet name also goes into the formulas that use the sheet. A formula on a deleted sheet shows `#REF!`,
  where SUM showed 0.
- Music: the tags and covers of old MP3 files (ID3v2.2) are read, also tags with an extended header or with protected
  0xFF bytes. Before, such songs showed only their file name.
- Music: volume and equalizer stay after a reload. A volume set before the first song no longer counts twice.
- Files: `.opus`, `.aac`, `.m4v`, `.ogv` and `.mkv` have their file type.
- Video: imported videos go into the Videos folder and are there again after a reload. Before, they were gone. The
  Picture-in-Picture button is hidden in browsers that do not have it.
- Color Lab: saved palettes open again (Open from VFS). The colors of the contrast checker and the gradient stay after a
  reload. The angle is off for a radial gradient, which has none.
- Color Lab: the APCA score is the real one (APCA-W3 0.1.9), such as 106 for black on white. Before, it was a rough
  estimate (114).
- Photos: the editor has Undo (button and Ctrl/Cmd+Z) for the last 10 steps: turn, flip, look, slider, arrow, text and
  pixelate. Imported AVIF pictures stay in the gallery after a reload.
- Emptying the trash no longer stops halfway when another tab deletes an item at the same time.
- A copy keeps the case of its extension (`A (2).JPG`), and a file with a very long name can be copied and restored next to another one.
- A restored file keeps its file type, and windows show at once the folders that the restore brings back.
- Search finds names and text with umlauts from macOS (stored as a letter plus an accent). In the trash it searches the original names, no longer the internal ones.
- A file moved into the trash folder leaves the recent files.
- Adding files from the computer (Files, desktop, dialogs): one file that cannot be read or stored no longer stops the others, and a message names it. Empty folders are added too, and two uploads at once no longer replace a file with the same name.
- Desktop: a file that cannot be moved to the trash gives a message. Before, nothing happened.
- Files: a window follows its folder when that folder, or one above it, is renamed or moved in another window or tab. Before, it jumped to Home or kept showing the old place. The column view updates every folder it shows.
- Files: a change in the folder no longer ends a rename that has just started, Escape shows the name again, and F2 with Enter no longer removes a space at the end of a name.
- Files: tags and search show every result. Before, they stopped at 200 without a hint.
- Files: moving or deleting a folder together with an item inside it (from search results) no longer reports a failure. Tags that cannot be saved and a trash that cannot be emptied give a message.
- Quick note widget: a change from another tab or app that arrives just before the note saves is kept as a copy, and a message names it. The note follows its file when the file or its folder is renamed or moved, saves the text before it shows another file, says when a save failed and tries again, and does not open files that are no text. It saves after 0.1 seconds instead of 0.5, so a reload loses less
- Widgets that stay open go on with the time: Habits, Journal, Tasks, Budget, Focus and Calendar show the new day after midnight (a click in Habits changed the day before), and Timetable goes on to the next course
- Pomodoro widget: a double click on Start no longer sets two reminders, and the widget follows a start or pause in another tab
- Tasks widget: the number counts all tasks that are due, not only the six in the list; World clock: time zones with half hours show the right difference; App launcher: “All apps” follows apps that are added or removed; Focus widget: a new daily goal shows at once
- Backup restore: a profile whose user name differs from the one in the backup shows the restored files. Before, the home folder was empty after "Replace", and "Merge" put the files into a second home folder. "Merge" also makes the wallpaper and attachments point to your home folder.
- Backup restore: a damaged file is recognized and refused. Before, a file with a changed byte was restored with wrong content and without a message.
- Backup restore: a backup with more than 65,535 files with binary content opens again. Before, it counted as damaged.
- Backup restore: "Merge" adds everything or nothing. Before, an error in the middle, such as a full storage, left half of the data.
- Backup restore: "Merge" with "Overwrite" keeps your Vault and Journal entries when the backup has another password, and your AI providers when the backup has no API keys. Before, nobody could open them again.
- Backup restore: open apps and other tabs no longer write old data over the restored data. Nexus asks you to close other tabs of the profile first.
- Backup restore: the messages are in your language and say that nothing was changed. After a wrong password, the field stays. The word "null" no longer shows in the preview.
- CS Lab: the checked topics of the syllabus belong to the profile and are in the backup. Before, all profiles shared them and a backup left them out.
- Help: the page about backups says what is not in a backup, what "Merge" keeps and what the Sync Folder copies.
- Files and desktop: a copy of the folder “v1.2” is called “v1.2 (2)”. Before, its name was “v1 (2).2”.
- Files and desktop: Paste finds files that you cut or copied also after they, or a folder above them, are renamed or moved. Before, it reported an error.
- Files: an added, pasted or renamed file no longer gets a name that looks the same as another one in the folder. Before, this happened with umlauts from macOS (stored as a letter plus an accent).
- Sheets: one copied cell or value fills the whole selection when you paste it, in one undo step. Before, only the first cell changed.
- Photos shows .jfif and .ico pictures also after a reload. Before, they were in the folder but not in the gallery.
- Photos and Pixel Art: the tooltips of Undo and Redo name the keys of your computer. Before, they said “Mod+Z”.
- Video: the screenshot button is off while there is no picture to save. Before, a click did nothing.
- Music: the repeat button shows and says if it repeats all tracks, this track or nothing. Before, all tracks and this track looked the same.
- Notes: the preview shows every picture that the export finds, also one with a path like `../pic.png` or outside the notes folder. Before, its place stayed empty.
- Desktop: the keyboard focus stays on the desktop when you remove the last widget or icon. Before, it was lost.
- Top bar: the open volume popover follows a volume or mute change from somewhere else, for example another tab.
- Sheets: in Firefox and Safari you can type into the cell you clicked. Before, the keys did nothing.
- Sheets: Ctrl+V pastes without a question from the browser in Firefox and Safari.
- After a copy in a browser that refuses the clipboard, the keyboard still works in the app. Before, the next keys did nothing.
- Write: the find field keeps the keyboard while you type. Before, the first match took it, and the next letters replaced text in the document.
- Write: Insert Table, Link and Image put it at the caret. Before, nothing was inserted.
- Voice Recorder, Camera and Screen Recorder name a file by what is in it: `.ogg` in Firefox, `.m4a` and `.mp4` in Safari. Before, every file was called `.webm`, and Screen Recorder could not start in an older Safari.
- Photos: brightness, contrast, saturation, blur and the presets change the picture in Safari, too. Before, they did nothing there.
- Notes, Flashcards, Present: Firefox showed each formula twice, once as a formula and once as its LaTeX source.
- Offline: every app works from the first visit on, also after a hard reload. Before, an app that you had not opened yet stopped working offline until the next normal reload. The pictures in App Center are there offline, too.
- Update: a file (except pictures) that arrives with wrong content, for example an error page, is refused, and you keep the version you have. Before, Nexus could stay broken after such an update.
- Update: Reload in the message starts the new version in the tab where you click it. Other tabs keep working and offer the reload themselves. Before, they reloaded at once without a question, and unsaved input could be lost.
- Update: Reload also works in the first visit and after a hard reload. Before, the message closed and nothing happened.
- Settings → Updates says when an update could not be loaded. Before, "Checking…" stayed for ever, or a new version was "ready" that was not.
- When a part of Nexus cannot be loaded, for example after a new release in a browser without offline storage, a message offers a reload. Before, the app only said that it stopped working.
- Screen Recorder and Camera: the browser asks before a reload, also the one of an update, ends a running recording. Before, the recording was lost.
- A page reload while an app is still starting no longer repeats what the app was opened for. Before, Calendar opened the event of a reminder again, "New event", "New snippet" and shared text could be added twice, and forms opened again.
- AI Chat: a window opened with "New chat" no longer makes one more empty chat at each reload.
- AI Assistant: a reload keeps your text and no longer sends it to the AI again.
- Terminal: a window opened with "Open Terminal here" no longer gets one more tab at each reload.
- Help: a reload shows the page that you read last. Before, it went back to the page that Help was opened with.
- Notes: a reload shows the note that was open last. Before, it went back to the note that Notes was opened with.
- Edit: a reload keeps the tabs as they were. Before, it went back to the file or the new tab that Edit was opened with, also when you had closed it.
- Photos: a picture opened from Files that you closed stays closed after a reload.
- Music: the shuffle button says if it is on or off, also to screen readers. Before, only its brightness showed it.
- Paint: a change that another window saves while Paint makes the image file no longer replaces your picture; Save asks. Before, the window showed the other picture, and the file got yours without a question.
- Write, Whiteboard, Mind Map, Present, Paint, Pixel Art, Sheets, Beat Lab, Synth: when another window or app replaces the open file with one that cannot be opened, your document stays as unsaved work, and Save asks before it replaces that file. Before, some apps closed without a question and the last good copy was lost, others replaced the new file without a question.
- Arcade Hub: a click on a star also shows the favorites that you changed in another window. Before, their stars stayed wrong until the next start.
- Search: what you pick in two browser tabs at nearly the same time counts in both. Before, the last tab overwrote the pick of the other one.
- Backup: after you merge an older backup, the best scores are right. Before, the wrong sums from version 1.1.1 came back and stayed.
- Desktop: in a small window, an icon that you drop no longer covers an icon that has its own place outside of the window.
- Budget: text of a new transaction whose accounts are all deleted no longer gives a message at each start, and other unsaved forms open again.
- Calendar: a quick entry without a title gets its name in your language. Before, it was always “New event”.
- Turing Machine: the status says “Halted” when the machine stops without a rule. Before, it showed `status.halted`.
- Sheets: a cell keeps every letter you type when it is only partly in view or scrolled away, and when the window or the keyboard of a phone changes the size of the table. Before, only the first letter stayed.
- Sheets: a .tsv file is always split at the tabs. Before, one with many commas in its first line came into the wrong columns.
- Sheets: a workbook file with two sheets of the same name opens, also when their formulas use each other.
- Write: Replace no longer leaves an empty link behind when it replaces the text of a link. Before, the saved Markdown had a link that nobody could see.
- Write asks before a save drops link definitions that no link uses, such as `[//]: # (remark)`, from a Markdown file. Before, they were gone without a word.
- Write: a footnote that is only an address, such as `[^1]: https://…`, stays a footnote. Before, a save made a link of it.
- Write: the last match is no longer colored after Find is closed with its button or with Ctrl+F, and a match in text without a paragraph is colored too.
- Write: Undo after a link, picture or table was inserted puts the cursor back to its place. Before, it went to the start.
- Backup: a restore no longer counts as failed when only the small mark after it cannot be written. Before, old text that waited to be saved could then run over the restored data.
- Settings: "Clear caches" keeps the files of the version before, which open tabs of that version still need.
- Profiles: the log of a deleted profile does not come back when another browser tab still has the profile open.
- Lock screen: the wait after wrong PINs is never longer than normal, also when the clock of the computer is set back.
- Settings: a PIN that cannot be saved because the disk is full shows the reason. Before, it showed `lock.error.22`.
- CS Lab: the list of learned topics from an older version is shown and kept when it cannot be moved to the profile, for example on a full disk. Before, the next tick deleted it.
- Edit: in a file with mixed line ends, each line keeps its own end on every save. Before, the second save could change lines that nobody touched.
- Edit: a reload keeps an empty new tab with its name.
- Code: the comparison with the saved file or with a snapshot shows the name of the file in an exported patch, and no longer says "Line ends differ" for each file with Windows line ends.
- Import: a text file keeps its byte order mark, which Excel needs to read a CSV file right.
- PDF Tools: two browser tabs that open the same session each keep the pictures of their pages. Before, one tab could delete those of the other, and pictures of a stored session were deleted after a minute.
- Photos: a picture opened from Files keeps its place in the order by date. Before, it was shown as the newest.
- Pixel Art: Undo also brings back the speed of the animation, and a change of the speed is a step of its own.
- Camera: after the camera is unplugged, the last picture goes away and a message says so. Before, the shutter button saved that picture again and again.
- Present: a first slide that starts with `---` and a note is shown. Before, it was taken for front matter.
- AI Assistant: indexing a folder no longer removes the documents of another folder whose name starts the same, such as "Notes 2" next to "Notes".
- Notes: Ctrl+P prints the note also when only the editor shows. Before, it printed the desktop.
- Notes: the preview shows a picture again as soon as another app has changed it. Before, it kept the old picture.
- AI Assistant: a reload also keeps the text that you typed and did not send yet.
- Updates: when a new version could not be installed, an open tab still offers the next one. Before, it stayed silent until a reload.
- Offline: after a hard reload while an update waits, apps that were not opened yet work without a connection too.
- Write: the text of a document is readable in the dark themes. Before, it was almost black on a dark page.
- Write: the word count is right for more than one paragraph. Before, the last word of a paragraph and the first word of the next one counted as one.
- Write: you can scroll to the left edge of a landscape or enlarged page. Before, a part of it was cut off. Print ignores the zoom of the screen.
- Write: the find field removes its marks and gives the caret back to the text, also when you close it with Ctrl+F or its button.
- Write: Code Block, Checklist, Table, Horizontal Rule and Table of Contents make real blocks at the caret, and what you type goes into them. Before, Chrome and Safari put a code block into the line as colored text, and Code Block and Checklist deleted the selected text. Now they take it over.
- Write: Enter after a heading or a list starts a normal paragraph. Before, that text had no space around it.
- Write: Enter in a checklist adds an item with a box, and Enter in an empty item ends the list. Before, the new item had no box. Bold words no longer split an item into columns.
- Write: the caret stays in its place when you make a list. Before, Chrome moved it to the start of the item. A list that you take away becomes paragraphs again, and the list and format buttons also work before the first click into the page.
- Write: Link without selected text inserts the address, and in a link it changes the address. Before, nothing visible happened. `example.com` goes to that website and no longer to a page of the desktop.
- Write: the toolbar shows the format at the caret. Before, the style list always showed “Normal Text”, so you could not turn a heading or a quote back into normal text.
- Write: Tab and Shift+Tab go through the cells of a table. Before, Tab left the document.
- Write: a new table has at most 20 rows and 10 columns, as its dialog says. Before, a very large number could freeze the window.
- Write: text from a white web page stays readable on a dark page in Chrome and Safari. Before, it kept its black color and white background.
- Video: Play on a damaged video says again that it cannot be opened. Before, the button did nothing after you closed the message.
- Learning labs: "Step forward" goes on after a step back from the last step. Before, the run counted as finished.
- CPU Lab: 16-bit floats, stored bits of special values, two's complement overflow and the overflow flag are right, the Fibonacci example computes its numbers, and a wrong program line is named and shown.
- Automata Lab: minimize and complement keep the language when transitions are missing, the empty word and wrong regular expressions are handled, and the run always belongs to the word in the field.
- Logic Circuit Lab: minimized expressions are really the shortest, XOR binds before OR, and the table of a latch says when it holds its value. Before, `A + B ^ C` had a wrong truth table.
- Unit Converter: ounce, stone, knot, gallon, psi and mpg use the exact factors, and wrong Roman numerals (`IIX`) and wrong decimal numbers (`0x10`) are refused.
- Calculator: a shift right stays inside the word size, and statistics keep small numbers. Before, very small values were shown as 0.
- Color Lab: a palette contains the color you chose, a hue is never 360°, grays have no random hue, and a contrast just below the limit is no longer rounded up to a pass.
- Data Structures: deleting from an AVL tree shows its rotations, a value that is already there or missing is no longer reported as inserted or deleted, and the tree stays right after a step back.
- Pathfinding: diagonal moves cost √2 in the result too, bidirectional search finds the shortest way, and mazes by recursive division always have a way. A saved grid keeps the heuristic and the diagonal setting.
- Graph Editor: Dijkstra stops with a message at a negative weight (before, it could run forever), negative cycles are named, maximum flow respects a capacity of 0, the bipartite check ignores directions, and the DOT import reads names, weights and comments that it lost before.
- Sorting: Shell sort sorts every list (before, many stayed unsorted or it never ended), radix sort sorts negative numbers, and an algorithm that cannot sort the input says why. New input during a race starts the race again.
- Turing Machine: the busy beaver with 3 states writes its 6 ones in 14 steps (before, 3 ones in 5 steps), "Steps executed" no longer counts the start, and a machine that halts exactly at the step limit counts as halted.
- Typing Trainer: a letter that you delete and type again counts once in the speed, German keyboards show the right finger for Y, Z, Ö and the signs, and signs typed with Option on a Mac are taken.
- Quiz: a question pack with a broken answer number is refused.
- Diff: "Previous change" at the first change goes to the last one. Before, it went to the one before the last.
- Synth: a preset file with missing or wrong values no longer changes a part of the sound. Synth says that it cannot open the file.
- When a file that is open changes twice in quick succession, the window shows the newest version. Before, a slow first version could replace it.
- Video keeps the chosen video and the playlist over a reload. Before, it went back to the file it was opened with.
- An app that was still starting at a page reload is in front again after it. Before, it came back behind the other windows.
- The login screen starts at the profile of this tab. Before, it started at the one that another tab used last.
- Breakout: Back in the level editor asks before it drops an unsaved level, and a test play returns to the editor with your level. Before, both dropped it without a word.
- CS Lab: the "Launch Tool" buttons look right from the start. Before, they had no style until a lab was opened.
- Screen Recorder: the hint is in the middle of the preview. Before, an empty video pushed it to the left.
- "Restart" after an app crash opens the file again, but does not repeat an action such as "new task". Before, the item was created a second time.
- Clock and Dev Tools show the same tab after a reload. Before, they went back to the first one.
- Removing a running Pomodoro widget also removes its reminder. The Journal and Budget widgets show all their content at their default size.
- Screen readers read the name of every icon button: in Photos (close, previous, next, favorite), Chat (remove a file) and Code (the search options).
- Sheets on a phone: a tap next to the fill handle selects the cell under your finger. Before, nothing happened there.
- Exams, Bookmarks, Timetable, Habits and Clipboard: a click such as ticking an exam topic, "Mark as Read" or another semester changes only that. Before, it also put back old values of the same entry and undid what another window or tab had saved meanwhile.
- Tasks: ticking a subtask (also in the widget), moving the tasks of a deleted project, and changing projects, sections and columns keep what another window has changed meanwhile.
- Journal: two windows no longer open the same unsaved draft, and a save no longer replaces the text that another window has just saved.
- Clipboard: the history keeps what two tabs copy at the same time. Before, the last one won.
- Write: Quote keeps the selected paragraphs apart. Before, Chrome and Safari made one paragraph of them. The Quote button, Normal Text and Enter in an empty line end a quote, also one from a Markdown file.
- Write: Clear Formatting also makes headings and list items normal text and removes the colors of a paragraph. Before, it changed only words.
- Write: Enter confirms the Link, Image and Table dialogs, and a new document has the caret in the page.
- Write: an exported HTML page has the borders of the tables, the font, and the paper size and margins for printing.
- Write: a rule, table or other block in the middle of a nested list no longer leaves an empty bullet.
- Write: a heading on several selected paragraphs makes a heading of each one. Before, Chrome and Safari made one heading of all of them.
- Write: Insert Link keeps addresses such as `mailto:4711@example.com` and `geo:50.1,8.2`. Before, it put `mailto:` or `https://` in front of them.
- Write: a checklist in a Markdown file keeps its empty items as boxes. Before, one empty item made the whole checklist a plain list with the text "[ ]".
- Write: Undo takes a table of contents back also on a very large page.
- Calendar: showing or hiding a calendar, moving an event, changing its length, saving its form and deleting its calendar change only that. Before, each also put back old values and undid what another window or tab had saved meanwhile, and a deleted event could come back.
- Clock: a timer that is used in two windows rings once, and a deleted one stays deleted.
- Vault: when two windows set the first master password, the first one counts and the other window asks for it. Before, the second one replaced it, and the entries saved with the first one could not be read.
- Tasks, Chat, Terminal and Code: `tasks done`, the time log, the sliders of a chat, the history and aliases of the terminal and the snapshots of a file keep what another window or tab has saved meanwhile.
- Breakout: Load, Clear and closing the window ask before they drop an unsaved level, as Back does.
- The Timetable widget shows all its content at its default size.
- Help: every help page says what its app does. Before, some promised functions that are not there, such as line charts in Sheets or blend modes in Paint. The Terminal command of the Sorting Visualizer is now `sorting`: as `sort` it could never run, because the Terminal has its own `sort`.
- Glide, Space Invaders, Runner, Block Pusher, Blockfall, Drifter, Pong and Racer: the gamepad works. The left stick also turns the snake, and Start closes the pause menu that it opened.
- Arcade: in Pong, Chess and Ultimate Tic-Tac-Toe from the lobby, each player uses the gamepad chosen there. Before, the lobby offered it, but the games did not read it.
- Chess, Checkers, Connect Four and Ultimate Tic-Tac-Toe: after an arrow key, Enter plays at the cursor. Before, it could press the button that was clicked last.
- Runner: a jump pressed just before landing no longer pushes the player into the floor.
- 2048 and Blockfall: on a German keyboard, Ctrl+Z takes a move back and Z turns the piece. Before, they were on the Y key.
- Grid Defense and Hexword: the achievements for a defeated boss and for three wins in a row can be reached. Before, nothing gave them.
- Chess: a PGN with its own start position is read and written, also when Black begins. The puzzle "Corner Box" starts from a legal position.
- Screen readers read the names of the cells and tools in the level editors, the fields of the memory tests in the Reaction Trainer and the menus of the Arcade lobby.
- Shortcuts: no two apps share one. New note is now Ctrl+Alt+O, new sheet Ctrl+Alt+G and open PDF Ctrl+Alt+Y; before, Mind Map, Present and Flashcards had the same keys and won. A shortcut that you choose in Settings wins over a default on the same keys.
- Files and Terminal: a name with an accent or umlaut is found in both ways that Unicode can write it, for example a file name from a Mac.
- Files: an added `.js` file opens in Firefox, and an added `.sh` file opens on Linux. Before, a message said that no app can open them. Add a file again if you added it before.
- Terminal: `find`, `du` and `grep -r` show the whole path in `/`. Before, the first letter was missing. `sort -uf` keeps "Apfel" and "Äpfel".
- Terminal: `diff` writes no color codes into a file or a pipe, and its exit status is 1 when the files differ. `sorting` says when it does not know a word. `habit done` and `vault totp` take the entry with exactly that name first.
- Documents (Write, Sheets, Whiteboard, Mind Map, Present, Paint, Pixel Art, Beat Lab, Synth, Photos, Code and Edit): when two windows or browser tabs save the same file at the same moment, the second one asks, and only once. Before, the text of the first was lost without a question.
- Notes: when two browser tabs save the same note at the same moment, both texts are kept, one of them as a conflict copy. Before, one could be lost.
- Tasks: a task that two browser tabs change at the same moment shows both changes in both. Before, one tab could keep the old title or notes on screen.
- Vault: an entry that another browser tab adds, changes or deletes shows at once. Two tabs that save different fields of an entry at the same moment keep both. Before, one was lost.
- Vault: a message says when an entry could not be copied, and when the browser does not let Nexus empty the clipboard after 30 seconds. Before, it always promised both.
- Vault, Journal, Budget, Habits, Bookmarks and Pixel Art: buttons, long user names and dialogs fit on a small phone. Before, Security Audit and Lock Vault were out of reach, and the dialogs were cut at the right.
- Vault, Journal and Budget: the security audit, the mood analytics and the expense split have a Close button, and Escape closes them.
- Calendar: on a phone the views are one row, so more of the week shows.
- Command palette: a click or tap on an entry right after typing always opens it. Before, new results could replace the entry during the press, and nothing happened.
- Menus, dialogs, popovers, the command palette and the window overview blur what is behind them again. Before, the texts of the window below shone through.
- Tool bars: a selection list is as wide as its text. Before, in many apps (Automata Lab, Turing Machine and others) each one took a whole row.
- Calculator, Clock, Budget, Journal, Password Vault and others use the colors of your theme everywhere. Before, some boxes stayed dark in a light theme, with unreadable text.
- Circuits: the tools are a bar above the drawing. Before, they covered a part of it.
- Small windows: Chess, Checkers, Connect Four, Sudoku, Typing Trainer, Photos, Focus, Color Laboratory, Unit Converter, Grade Tracker, Clipboard, Screen Recorder and System Monitor show all their controls. Before, boards and buttons were cut, because the layout asked for the size of the screen.
- Small windows: in Quiz Arena, Match-3 Puzzle, Ultimate Tic-Tac-Toe, Voice Recorder and the board games you can scroll to the top of the content, and the record button stays in view. Before, the upper part was out of reach.
- Neon Glide: the game waits for your first key or tap and says so. Before, the glider fell at once, before you could look.
- Synth: the sliders stay in their boxes, and the piano keys are white and black with readable names in each theme.
- Profile: a small window shows the level and the tabs completely. Before, it scrolled sideways.
- Mind Map: the map is in the middle when you open it and stays there when the window changes its size. Before, it was at the edge or outside.
- German: Mind Map, the tool bar of Notes and an empty Journal entry have no English words any more, and the year in Profile has no dot ("2.026").
- Clipboard, Turing Machine and Solitaire: the search text does not start under its icon, the head of the machine does not cover the cell, and the signs of the cards are not cut in a small window.
- Mahjong: blocked tiles are darker and no longer see-through. Before, the signs of two tiles were on top of each other.
- Light theme: the prices in Grid Defense, the turn in Connect Four, the lists in Camera and Video Player, the note graph and the checked background of Paint and Pixel Art Studio have readable colors.
- Security: updated packages with known holes, among them the one that cleans Markdown before it is shown.
- Circuits, Graph Lab and Automata: the drawing is in the middle of its area, and it becomes smaller when the window is too small for it. Before, it was in the top left corner or cut.
- Pathfinding: the start, the goal and the whole grid are visible in a small window. A click finds the correct cell there too.
- Turing Machine and Beat Lab: the last column of the rule table and the name of the pattern are not cut.
- Diff: on a phone, the buttons of the two inputs do not lie on each other.
- Neon Pong, Blockfall and Void Drifter: the menu has a solid background. Before, the game was visible through it and the touch buttons were hard to see.
- Clock and Calculator: in a maximised window, the cards and the keys keep a normal size.
- German: the keys are "Strg", "Umschalt" and "Leertaste" in all lists of shortcuts, and the games say "gegen KI".
- Exams, Tasks and Grades: dates and grades follow your language. Before, Exams and Tasks showed "2026-12-25", and Grades showed "1.65" in German.
- Flashcards: the list of cards does not show the signs of the formatting ("**").
- Music, Video Player, Voice Recorder, PDF Tools and the chart of Sheets: when there is nothing to show, they say what to do.
- Games: the pause sign is larger.
- Light themes: green and amber text, for example in the badges of Grades, Exams and Timetable, is darker and easier to read. New light themes from the Theme Editor get the darker colors too.
- Light themes: text, status badges, active items and diagrams in Grades, Budget, Calculator, Clock, Password Vault, AI Chat, Journal, Calendar, Timetable, Music, Photos, Camera, Video Player, Notes, ArchLab, Circuits, Automata, Graph Lab, Data Structures, Reaction Trainer and other apps use theme tokens and stay readable.

## [1.1.1] — 2026-12-09 — Hardening

### Fixed

- Apps that return a cleanup function from `mount()` (2048, the engine games, Arcade, the CS Lab tools and 20 more) now clean up on close. Before, their key handlers, game loops and gamepad polling kept running: after 2048 closed, W/A/S/D did nothing in any text field. An app closed while it was still starting is cleaned up too.
- Camera, Video, Photos, Music, Recorder, Screen Recorder, Synth, Beat Lab and Color Lab save to the file system again (they used `ctx.vfs`, which does not exist). In dev builds and tests, an unknown `ctx` member now throws an error that names it.
- Backup restore in "merge" mode: merged files show in their folders again.
- Sync Folder deletes a file that was deleted on the other side (the app side goes to Trash) instead of copying it back. It deletes only when its last sync with that folder came from the same profile, so a new profile or browser pulls the files instead.
- Whiteboard and Mind Map remove their key and resize handlers on close; Space works in editors again, and Ctrl+S no longer writes a closed board.
- After a reload, minimized windows stay minimized and the saved workspace stays current. Removing the current workspace no longer freezes its windows.
- Window and app shortcuts do nothing while the command palette or a dialog has the focus.
- Camera turns off when its window closes during the permission prompt.
- 2048: the score no longer shows NaN after the first move, and merges play their sound again.
- Reaction Trainer: the best time in the classic, aim and choice tests is the fastest one, not the slowest. A slower time no longer earns more XP.
- Circuits and Number & CPU Lab: Save State and Load State work again (with the file dialogs). Export PNG works in Circuits, Number & CPU Lab and Turing Machine, and Turing's Export SVG saves an SVG. Exports from the CS Lab tools go to your Pictures folder and show where they were saved.
- Graph Lab: max flow starts at the selected start node and ends at the last other node. Before, a directed graph always gave 0. In an undirected graph each edge now carries flow both ways.
- Number & CPU Lab: 32-bit binary addition gives the right sum and flags (it was always 0). Negative operands show their two's complement bits.
- Save State in Automata, Data Structures, Pathfinding, Graph Lab, Turing Machine and Sorting works again: it wrote to `/home/documents`, which does not exist. Save As in Write, Paint, Whiteboard and Mind Map suggests your Documents folder.
- A window that is restored, focused or closed while it minimizes no longer disappears afterwards or moves the focus.
- Tapping Ctrl (⌘ on a Mac) on the lock screen no longer opens the launcher behind it.
- The window switcher (Alt+`) no longer breaks when a window in its list closes, and it closes when the browser window loses focus.
- Without IndexedDB (localStorage fallback), a full storage no longer saves half of a change. Before, a migration could save its data but not its new version and run again after a reload.
- Dragging a dock icon works again when a pinned app is also in a dock folder.
- With the same profile open in two tabs, a dock change in one tab shows in the other at once, and a save in one tab no longer drops dock folders or pinned apps changed in the other.
- Signing out of a guest profile no longer leaves its database behind: the session save on page hide can no longer re-create the deleted database.
- Closing the tab while the desktop still reopens its windows no longer saves a session with only some of them.
- "Ungroup" on a dock folder keeps the apps that are turned off in App Center; they come back pinned when you turn them on again.
- Synth and Screen Recorder close their audio contexts. Before, each Synth window and each recording with the microphone left one open, and the browser refuses new ones after a few.
- Slideshow wallpaper: moving the Dim or Blur slider no longer starts extra slideshow timers (the pictures changed far too often), and a slow picture no longer replaces a newer one.
- Music, Recorder, Photos and the lock screen release the memory of pictures and recordings they no longer show.
- Photos: "Set as wallpaper" works (it saved a temporary link the desktop could not show).
- Photos, Automata, Pathfinding, Graph Lab, Nonogram, Life, Runner and the Breakout level editor remove their window mouse handlers on close. Before, each closed window stayed in memory.
- Recorder and Screen Recorder turn off the microphone and screen capture when their window closes during the permission prompt. A second click on Record while the prompt is open no longer asks twice.
- Clock: the stopwatch stops when its window closes. Camera: closing the window during the self-timer no longer takes and saves a photo. Reaction Trainer: the choice test removes its key handler when it ends.

### Known issues

- Camera still asks for the microphone in photo mode, and its error messages are English only.
- Small follow-ups from the code review of this release stay open (H5–H7, H11, H12).
- One WebKit end-to-end test (`tests/e2e/phase13.spec.js:80`, theme editor) fails now and then; it also failed before this release.

## [1.1.0] — 2026-11-15 — UI/UX Rework & Design System v2

### Added

- **Nexus HUD**, the new default theme: amber accent, cyan focus ring, bevelled window, dock and palette frames, grid wallpaper. Every theme now derives the full set of color roles (surfaces, borders, focus, status tints with readable text, chart colors).
- **Design system v2** (`src/ui/components.js`, `controls.css`): segmented control, tabs, list rows, panels, badges, empty states, skeletons, toolbars, status bars, sliders with values, and the `createAppFrame` app layout whose sidebar becomes a sheet in narrow windows. Catalogue and voice guide in `docs/design-system.md`.
- **Shell:** first-boot setup inside the Welcome window, a dock _rail_ style at any edge, dock folders/stacks, grouped command palette results, launcher category chips, at most two toasts at a time grouped per app.
- **Top-bar app menu:** the app name opens the window menu; apps add File/Edit/View menus with `ctx.window.setMenu()` (Write, Paint, Whiteboard, Mind Map).
- Settings: window and dock corners (bevelled or rounded) and density (comfortable or compact).

### Changed

- 14 sidebar apps (Notes, Tasks, Calendar, Bookmarks, Budget, Journal, Vault, Flashcards, Music, Chat, HTTP Client, Snippets, Recorder, Developer Tools) and Help use the shared app layout, so they work on phones and in narrow windows.
- App CSS uses design tokens only: hard-coded colors 1,813 → 169 (game art), app-specific control styles 101 → 0, literal font sizes 464 → 17. Light themes and High Contrast now apply inside every app, app text follows the font-size setting, and transitions follow the animation level.
- App descriptions are one plain sentence each in English and German; all-caps buttons are sentence case.

### Fixed

- The B1–B8 issues from the phase 14 audit, each with a regression test.
- 0 axe serious/critical findings in all 91 apps (was 68): named icon buttons, fields and sliders, focusable scroll regions, game boards that name every square.
- Message keys with dots in 8 media apps that showed as raw keys; 29 icons that rendered as empty boxes; Calendar's main view squeezed to 34 px; windows that grew wider than the screen; 63 buttons that used an undefined class and rendered unstyled; HTTP Client request editors that never showed their text; math in a Notes checklist item leaking markup into the text; a background window taking focus from the open palette; Present reacting to keys pressed in other windows.

## [1.0.1] — 2026-11-14 — Performance, Cross-Browser & Test Stability

### Performance

- **Mobile Boot Optimization (`src/kernel/system.js`, `src/shell/`):** Gated eager `AudioContext` instantiation behind real first-gesture listeners (`pointerdown` / `keydown`), lazy-loaded secondary boot/assistant/plugin/search helpers (`whats-new.js`, `ai`, `search/sources.js`, `commands`, `plugins/package.js`, `wallpaper.js`), and tightened boot splash timing (`900 ms` first visit / `450 ms` repeat).
- Shrinks the initial JS entry bundle from `180.65 kB` to **`161.88 kB` gzipped** (under 200 KB budget) and lifts live Mobile Lighthouse Performance from `69` (`TBT 1,670 ms`) to **`99`** (`FCP 0.8 s`, `LCP 2.0 s`, **`TBT 0 ms`**, Desktop **`100`**).

### Fixed

- **WebKit IndexedDB & Shortcut Compatibility (`src/services/vfs/vfs.js`, `src/services/storage/serialize.js`):** Stored binary VFS files as `Uint8Array` (keeping backwards-compatible reads for existing `Blob` records) to eliminate WebKit `UnknownError` during IndexedDB writes, added alignment-safe binary chunk round-tripping in `.nexus-backup`, handled macOS/WebKit `Option+P` via `e.code === 'KeyP'` in Files, kept Settings sidebar buttons stable across refreshes, and ignored synthetic `pointermove` events on Command Palette re-renders.
- **Accessibility (`src/shell/topbar.js`):** Updated `.nx-tb-clock` `aria-label` to include the visible clock text prefix (`"${label}, Calendar"`), clearing the `label-content-name-mismatch` audit (`100` Accessibility).
- **Notes & E2E Stability (`src/apps/notes/index.js`, `tests/e2e/`):** Serialized note renames to avoid race conditions, made keyboard modifier helpers platform-aware (`Meta` on Apple platforms, `Control` elsewhere), closed arcade game windows cleanly between sub-checks for WebKit software-rendering stability, ignored top-level `file://` navigation differences in Firefox `lite.spec.js`, and extended `smoke.spec.js` timeouts to `240 s` when `NEXUS_BASE_URL` runs against cold CDN precaching.

### Changed

- **Cross-Browser CI (`.github/workflows/ci.yml`, `playwright.config.js`):** Added dedicated `cross-browser` GitHub Actions matrix jobs running the full Playwright Web + Nexus Lite (`file://`) suites on **Firefox** and **WebKit** alongside **Chromium**.

## [1.0.0] — 2026-11-13 — Ecosystem, Polish & Final Release

### Added

- **Sandboxed Plugin SDK (`src/services/plugins/`):**
  - Install plugins from `.nexus-plugin` (zip or JSON bundle), VFS folders, or single `.js` files with `@nexus-plugin` headers.
  - Real browser isolation: plugins run inside `<iframe sandbox="allow-scripts">` (opaque `null` origin, no `allow-same-origin`) with strict inner CSP and per-instance `channelId` + `event.source`-verified `postMessage` RPC bridge.
  - Permission-checked access to VFS, notifications, clipboard, intents, scheduler, and AI; `system` permission permanently blocked; permission prompt & revocation in **Settings → Apps**.
  - Support for desktop plugin widgets, plugin-contributed OS themes, plugin terminal commands, crash isolation, and **Dev Mode** auto-reload when watching a VFS folder.
  - Added two complete examples in `examples/plugins/` (`pomodoro-stats/` and `markdown-wordcloud.js`) and `docs/plugin-sdk.md`.
- **Theme Editor & Personalization (`src/apps/settings/pages/theme-editor.js`):**
  - Live design token editor with real-time OS preview, WCAG AA/AAA contrast warnings, palette extraction from current wallpaper (`src/ui/color-extract.js`), Color Lab theme integration, and `.nexus-theme` JSON import/export.
  - Window corner radius slider, font family selector, icon accent style (`outline` / `filled`), and **Titlebar Style** switch (macOS left traffic lights vs. Windows right buttons).
  - Advanced Custom CSS with live toggle and Boot Safe Mode escape hatch, plus exportable/importable **Profile Cards**.
- **Zero-Backend Sync & Data Portability (`src/services/backup/`):**
  - Restore wizard with side-by-side merge conflict detection (`inspectMerge`) and backup reminder polish.
  - **Sync Folder** via File System Access API (`src/services/backup/sync-folder.js`) for Chromium browsers with two-way conflict detection and honest fallback notice on Firefox/Safari.
  - Device-to-device transfer combining exported archive files with an offline SVG QR pairing summary (`src/ui/qr.js`).
- **Onboarding, Discoverability & Gamification:**
  - Interactive, skippable 5-step First-Run Tour (`src/shell/tour/tour.js`), max-daily feature discovery tips (`src/services/tips/tips.js`), Demo Profile creator (`src/services/profiles/demo.js`), Boot Safe Mode (`Shift` / `?safemode=1`), and "What's New" modal (`src/shell/whats-new.js`) powered by `CHANGELOG.md`.
  - Central **Profile & Achievements** app (`nexus.profile`) displaying XP, level progress, app activity breakdown, OS-wide achievements (`src/kernel/os-achievements.js`), yearly **Nexus Wrapped** summary, and subtle desktop easter eggs (`src/shell/easter-eggs.js`).
- **Accessibility, Security, Offline Audits & v1.0 Documentation:**
  - Automated WCAG 2.0/2.1 AA Playwright audit (`tests/e2e/a11y.spec.js` via `@axe-core/playwright`) plus keyboard focusability & ARIA labeling improvements across Profile, App Center, File Explorer, Markdown checkboxes/code blocks, and CodeMirror scrollers.
  - Historical version data migration tests (`tests/unit/migrations-v1.test.js` with `v0.1` and `v0.6` snapshots).
  - Complete documentation suite (`docs/plugin-sdk.md`, `docs/app-api.md`, `docs/design-system.md`, `docs/testing.md`, `docs/offline-audit.md`, `docs/security.md`, `docs/release.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, GitHub issue templates, and updated `README.md`).

### Fixed

- Exposed `kv` on the profile `System` handle in `src/kernel/system.js` and fixed `.then().catch()` error handling in `src/shell/boot.js` plus `sys.systemApi('nexus.shell')` invocation in `src/shell/whats-new.js`.
- Prevented Settings intent handling (`src/apps/settings/index.js`) from mutating `info.args` on reload.

## [0.12.0] — 2026-11-13 — AI Workspace

### Added

- **AI Provider Layer (`src/services/ai/`):**
  - Universal provider abstraction (`listModels()`, `chat(messages, options)` with streaming tokens, `cancel()`, `embed(texts)`).
  - Native adapters for **Ollama** (`/api/tags`, `/api/chat`, `/api/embed`), **Lemonade** (OpenAI-compatible server), **OpenAI-compatible endpoints** (LM Studio, llama.cpp server, vLLM, LocalAI, OpenRouter, etc.), and **Anthropic Messages API** with browser header handling.
  - Profile manager with multiple saved profiles and diagnostic connection testing (offline, DNS/connection refused, CORS blocked, 401 unauthorized, model not found).
  - Security: device-key AES-GCM encryption at rest for API keys; never exposed in backups or logs unless opted in.
  - Live token and timing statistics per message (tokens in/out, tok/s, latency, duration).
  - RAG knowledge indexing engine: chunking with overlap, vector storage in IndexedDB, cosine similarity retrieval, note citations with intent links.
  - OS tool calling: structured actions (create note, append note, search notes, create task, list today's tasks, create calendar event, start focus session, open app, set theme/wallpaper, create flashcards) with interactive user approval confirmation cards.
- **Nexus Chat (`nexus.chat`):**
  - Multi-conversation management with search, pin/unpin, folders, rename, delete, and archive.
  - Markdown message rendering with syntax-highlighted code blocks, KaTeX math rendering, tables, and copy actions.
  - Streaming responses with stop button, regeneration, and message branching/editing with variant navigation.
  - Model & parameter switcher per conversation (temperature, top-p, context length, system prompt).
  - Personas / assistants library (CS Tutor, Translator, Code Reviewer, Exam Coach) with custom prompt injection.
  - Prompt templates library with dynamic variable replacement (`{{topic}}`, `{{language}}`, etc.) and variable form prompt modal.
  - Context attachments: VFS files, code snippets, drag-and-drop, and images for vision-capable models.
  - Side-by-side Code Assistant panel with "Apply to Code" actions from assistant code blocks and diff viewer integration.
  - Compare mode to query multiple models side-by-side.
  - Speech synthesis read-aloud support.
  - Export conversation as Markdown, JSON, or HTML, and import from JSON.
- **Nexus Assistant (`nexus.assistant`):**
  - Quick AI assistant app with action presets: "Ask AI", "Explain", "Summarize", "Translate", "Refactor", "Fix grammar".
  - Quick action toolbar with copy, replace, and append integration across the OS.
- **Cross-App AI Integrations:**
  - **Terminal:** `ai "question"` command and `ai explain <command>` with `--help` and streaming CLI output.
  - **Notes:** AI toolbar assistant dropdown for summarize, continue writing, fix grammar, translate, outline, and explain selection.
  - **Playground:** AI assistance button to explain code, fix runtime errors, and optimize snippets.
- **AI Settings & Help Documentation:**
  - Settings page (`src/apps/settings/pages/ai.js`) for managing active providers, adding/editing profiles, testing connections, and viewing token usage stats.
  - Setup guides in Help Center (`src/apps/help/docs/{en,de}/ai-setup.md`) covering Ollama setup, CORS origins (`OLLAMA_ORIGINS`), Lemonade, and local OpenAI endpoints.
- **Testing & Quality Assurance:**
  - Unit tests for adapters, orchestrator, and prompt template parser in `tests/unit/ai-*.test.js` (1,065 unit tests passing).
  - End-to-end Playwright test suite `tests/e2e/ai.spec.js` asserting empty state, provider configuration, connection diagnostics, streaming chat with KaTeX math and code blocks, Code panel toggle, Assistant quick actions, and Terminal `ai` command.

## [0.11.0] — 2026-11-12 — Media Center Suite

### Added

- **Nexus Music (`nexus.music`):** full-featured offline music library and player with VFS scanning and local file import; custom zero-dependency ID3v2, Vorbis comment, and MP4 tag parsers; library views by songs, albums, artists, and playlists; playback queue, seek, shuffle, repeat, volume, playback speed, and gapless playback; custom synchronized `.lrc` lyrics viewer; 10-band equalizer (BiquadFilterNodes) with genre presets; audio visualizer with 5 canvas visualization modes (bars, circular spectrum, waveform, bass particles, starfield); MediaSession API integration with OS lock screen controls and hardware media keys; desktop mini player widget and Quick Settings notification center media card; podcast/audiobook mode with skip ±15/30s and position remembrance.
- **Video Player (`nexus.video`):** offline video player for web-supported video formats (`.mp4`, `.webm`, `.ogv`); responsive controls with custom seekbar, frame-by-frame stepping, playback speed (0.25x–3x), fullscreen, and native Picture-in-Picture; custom zero-dependency WebVTT and SubRip (`.srt`) subtitle parser with customizable subtitle size, color, and vertical offset; CSS-based live video filters (brightness, contrast, saturation); snapshot frame capture to `/Pictures`; position memory per video.
- **Image Viewer & Editor (`nexus.photos`):** photo gallery with virtualized responsive grid, date/size sorting, albums, and favorites; viewer with smooth wheel/pinch zoom, pan, fit/fill, fullscreen, and timed slideshow transitions; custom zero-dependency JPEG EXIF parser extracting camera metadata, lens, exposure, ISO, date, and GPS coordinates; non-destructive canvas photo editor supporting rotate, flip, free and fixed-ratio cropping, adjustments (brightness, contrast, saturation, warmth, vignette), preset filters, and privacy EXIF scrubbing; side-by-side comparison mode; intent integration to set photo as desktop wallpaper or user avatar.
- **Voice Recorder (`nexus.recorder`):** audio recorder using MediaRecorder with live waveform oscilloscope, volume level meter, pause/resume, and direct save to `/Music/Recordings`; interactive playback with playback speed adjustments (0.5x–2x); waveform trimming of start/end boundaries; lecture bookmarks with timestamped markers and notes; noise gate processing.
- **Camera / Photo Booth (`nexus.camera`):** webcam photo booth with countdown timer (3s, 5s, 10s) and multi-shot burst mode; WebGL live shader filters (grayscale, sepia, neon edges, pixelate, mirror, thermal); video clip recording; BarcodeDetector integration for live QR code scanning; direct image and clip export to `/Pictures` and `/Videos`.
- **Screen Recorder (`nexus.screenrecorder`):** screen and window capture utilizing `getDisplayMedia` + `MediaRecorder` with optional microphone voiceover; floating toolbar overlay with recording duration indicator; automated export to `/Videos` in WebM format.
- **Beat Lab Drum Machine (`nexus.beatlab`):** 16-step matrix drum sequencer with 8 tracks; fully algorithmic Web Audio synthesized drums (kick, snare, closed hi-hat, open hi-hat, clap, tom, rimshot, cowbell) with configurable pitch, decay, and tone; lookahead Web Audio scheduler with swing and tempo controls; mute/solo per track; multi-pattern chaining (Patterns A, B, C, D); built-in presets (Synthwave Arcade, 808 Trap, 909 Techno, Lo-Fi Chill); offline rendering to 16-bit PCM `.wav` files via `OfflineAudioContext`; project save and load to `/Music`.
- **Synthesizer (`nexus.synth`):** polyphonic synthesizer featuring dual oscillators (sawtooth, square, sine, triangle, noise), octave, semitone, and fine detune; multi-mode BiquadFilter (lowpass, highpass, bandpass, notch) with dedicated filter envelope; ADSR amplitude envelope; LFO with rate, depth, and destination routings (filter cutoff, pitch); built-in effects rack (delay with feedback and wet mix, algorithmic impulse response reverb, waveshaper distortion); 3-octave interactive on-screen keyboard, computer keyboard keybinding mapping, and Web MIDI API integration; built-in presets (Cyberpunk Lead, Retro Bass, Ambient Pad, 8-bit Arp); real-time oscilloscope and frequency spectrum canvas visualizer; programmable arpeggiator (up, down, up-down, random).
- **Media Center Playwright Suite:** added `tests/e2e/media.spec.js` asserting launch, UI verification, controls, and interaction across all 8 Phase 11 applications.

## [0.7.0] — 2026-11-10 — Developer Toolkit

### Added

- **Code Playground:** HTML/CSS/JavaScript multi-language sandbox with live preview iframe (`sandbox="allow-scripts"`), captured interactive console (log, warn, error, table, object inspection, expression execution), resizable side-by-side/stacked/editor-only layouts, single-file HTML import/export, URL-hash sharing, starter templates (Blank, Canvas game loop, CSS 3D animation, Fetch demo, Web Component, mini-p5 drawing helper), terminal command `playground [template]`.
- **Nexus Code:** full-featured multi-file IDE with recursive VFS file tree explorer, tabbed workspace, CodeMirror 6 with Shadow DOM isolation, syntax token themes, multi-cursor, find/replace across project files (case, whole word, regex), `Mod+P` Quick Open file switcher, `Mod+G` Go to Line, sandboxed live web project preview (`index.html` with asset blob URL resolution), Node-Lite Worker runner (`runner.worker.js`) executing JS files with console output, local history snapshots with visual diff comparison, terminal command `code [path]`.
- **Developer Tools Toolbox:** unified suite of utilities:
  - _JSON Toolkit:_ format with customizable indentation, minify, syntax validation with line/column pointers, key sorting, escape/unescape, tree viewer with path copying, JSON ↔ CSV converter, JSON ↔ YAML converter, JSON → TypeScript / JSDoc type generation, JSONPath queries, JSON Schema validator.
  - _Crypto & Encodings:_ Base64 (text, file, URL-safe), Base32, Hex, Binary, URL encode/decode, HTML entities, Unicode escapes, Punycode, hash suite (MD5 custom implementation, CRC32, SHA-1, SHA-256, SHA-384, SHA-512 via SubtleCrypto), hash verification against expected hash, HMAC with secret key, educational AES-GCM password-based encryption/decryption, RSA/ECDSA key pair generation with PEM/JWK export.
  - _Regex Tester:_ live pattern matching with regex flags, match highlighting, numbered/named groups table, replace preview with back-references (`$1`, `$<name>`), cheat sheet and common pattern library (email, URL, IPv4/6, dates, German postal codes, IBAN), worker-isolated evaluation with execution timeout against catastrophic backtracking, token-by-token regex explanation in English/German, test assertions mode.
  - _Small Utilities:_ JWT decoder (header/payload viewer, expiry badge, HS256 signature verification), UUID (v4/v7), ULID, and NanoID batch generators, Unix timestamp converter (seconds/ms ↔ ISO 8601 ↔ local/relative), number base converter (base 2–36, two's complement, endianness), Cron expression tool (plain English/German schedule translation, next 10 trigger times), text case/slug/dedupe/line sorting transforms, lorem ipsum generator, Markdown table editor/generator (table → MD/HTML/CSV), CSS generators (box-shadow, border-radius, gradients, clip-path, cubic-bezier easing preview, flexbox/grid visual playground), SVG viewer with basic optimizer and PNG conversion, QR code generator, fake data generator with schema export (names, emails, dates, addresses).
- **Diff Viewer:** side-by-side and unified inline diff visualization powered by LCS algorithm, line-by-line and character-level differences, whitespace and case sensitivity toggles, jump between change hunks, compare pasted text or VFS files, unified `.patch` file export, terminal command `diff <file1> <file2>`.
- **Color Laboratory:** color space conversions (HEX, RGB, HSL, HSV, CMYK, OKLCH, CSS Named colors), interactive color picker with sliders and EyeDropper API, color harmony palette generator (complementary, analogous, triadic, tetradic, monochromatic, tint/shade stairs, lock & randomize), WCAG 2.x AA/AAA and APCA contrast ratio checker, color blindness simulations (protanopia, deuteranopia, tritanopia, achromatopsia), CSS gradient generator (linear, radial, conic), image color extraction via k-means clustering in worker, one-click export to OS accent theme and CSS/SCSS variables, terminal command `color [value]`.
- **HTTP Client:** API request builder supporting GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS, query parameter and header key-value editors, JSON/form/raw request bodies, Bearer token and Basic auth helpers, response inspector with status, latency, payload size, headers, formatted JSON tree, HTML preview, image viewer, environment variables with `{{baseUrl}}` interpolation, curl and fetch code snippet generators, offline and CORS diagnostic explanations, request collection import/export, terminal command `curl`.
- **Snippet Manager:** code snippet library with syntax highlighting, search across titles/tags/content, language tagging, one-click clipboard copy, drag-and-drop JSON collection import/export, integration with Code Playground and Nexus Code via system intents, terminal command `snippet <query>`.
- **Developer Tools End-to-End Suite:** added Playwright test suite `tests/e2e/devtools.spec.js` asserting launch and UI verification across all 7 Phase 7 apps.

## [0.6.0] — 2026-11-10 — Office & Creative suite

### Added

- **Nexus Sheets:** full-featured spreadsheet with virtual scrolling grid (smoothly handles 10,000 × 100 cells), column/row headers and resizing, freeze rows/columns, and multi-sheet tabs; cell and range selection with keyboard extension, copy/paste (including external TSV clipboard support), and drag fill handle for numbers and formula series; custom zero-dependency formula engine with A1 / $A$1 references, range operators, circular reference detection, incremental recalculation, and error values (`#DIV/0!`, `#REF!`, `#NAME?`, `#VALUE!`); 40+ built-in formula functions (SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, COUNTIF, SUMIF, AVERAGEIF, IF, IFS, AND, OR, NOT, ROUND, ABS, SQRT, POWER, MOD, CONCAT, LEFT, RIGHT, MID, LEN, UPPER, LOWER, TRIM, TODAY, NOW, DATE, YEAR, MONTH, DAY, VLOOKUP, XLOOKUP, INDEX, MATCH, STDEV, MEDIAN, RAND, RANDBETWEEN); number, currency, percent, date, and decimal formatting; bold, italic, text/fill colors, text alignment, and cell borders; sort and filter ranges; find & replace; interactive canvas charts (line, bar, pie, scatter) embedded on the sheet; `.nsheet` JSON storage in the VFS with CSV and TSV import and export; 100-step undo/redo stack.
- **Nexus Write:** rich text document editor with page layout view (A4 and Letter paper sizes, configurable margins) and print CSS styles for crisp PDF export; formatted headings, bold, italic, underline, strikethrough, bulleted and numbered lists, task checklists, blockquotes, code blocks, links, tables, images, horizontal rules, text colors and highlights; document outline inspector, live word and character counters, and estimated reading time; `.ndoc` structured JSON document format in the VFS with Markdown and HTML import and export; DIN 5008 formal letter, modern CV, and report document templates; find & replace.
- **Nexus Whiteboard:** infinite canvas with smooth pan, zoom, and touch gesture support; tools for select/move, pressure-sensitive pen, highlighter, eraser, shapes (rectangles, ellipses, straight lines, and dynamic connectors that stay anchored to shapes), rich text labels, and colored sticky notes; stroke colors, stroke widths, fill colors, opacity, and font sizes; shape grouping/ungrouping, z-index layering (bring to front / send to back), alignment/distribution guides, and snap-to-grid; Flowchart, Kanban, Retro, and SWOT analysis templates; presentation mode stepping through frames; `.nboard` JSON format in VFS, plus high-res PNG and SVG vector export.
- **Nexus Mind Map:** keyboard-first visual ideation canvas (Tab for child nodes, Enter for siblings, arrow key tree navigation, Delete to remove); automatic tree layouts (Right-side tree, Radial mind map, Hierarchical org chart); custom node colors, category icons, and expandable Markdown notes per node; `.nmap` JSON file format in VFS with Markdown outline import and export, plus SVG and PNG visual export.
- **Nexus Paint:** raster image studio with multi-layer canvas support (add, duplicate, delete, reorder, toggle visibility, adjust layer opacity, and merge down); configurable blend modes (source-over, multiply, screen, overlay, darken, lighten, color-dodge, color-burn, hard-light, soft-light, difference, exclusion); brush engine (round, soft, pencil, spray), eraser, flood fill with tolerance, shape drawing, and text stamping; color adjustments (brightness, contrast, hue/saturation, invert, grayscale, and box blur); symmetry mode and canvas crop/resize; `.npaint` JSON project file format preserving layers in VFS, plus PNG, JPEG, and WebP raster export.
- **Pixel Art Studio:** retro sprite and animation editor with configurable canvas grid (8×8 up to 256×256); pencil, eraser, line, circle, rectangle, flood fill, color picker, and horizontal/vertical mirror drawing; classic retro color palettes (PICO-8, Game Boy 4-shade, Commodore 64, NES) alongside custom color swatches; frame-by-frame animation timeline with onion skinning, adjustable frame duration, and looping playback preview; custom zero-dependency GIF89a encoder producing animated `.gif` files, scaled PNG export, and multi-frame sprite sheets; intent integration to set creations as wallpaper or user avatar.
- **Nexus Present:** Markdown-powered presentation slide authoring using `---` delimiters, live presenter split-view with elapsed stopwatch, current time, speaker notes, and next-slide preview; full-screen slideshow mode with keyboard and clicker controls; themes matching OS aesthetics (Nexus Dark, Clean Light, Terminal Retro, Cyberpunk Neon, Warm Paper); KaTeX MathML equation rendering and syntax-highlighted code blocks; standalone self-contained offline HTML export and print-to-PDF support.
- **PDF Tools:** zero-dependency PDF 1.4 binary generator and document scanner utility; multi-image combiner converting JPEG/PNG images into multi-page PDF documents with A4, Letter, and Fit-to-Image page geometry; 90-degree page rotation, reordering, and page removal; integrated PDF preview viewer with direct download intent.
- **App Center & Desktop Integration:** added real screenshot assets for all 8 Office & Creative applications across App Center and documentation; added desktop context menu and file intent associations (`.nsheet`, `.ndoc`, `.nboard`, `.nmap`, `.npaint`, `.pdf`, `.gif`).
- **Office & Creative End-to-End Suite:** added comprehensive Playwright test suite `tests/e2e/office-creative.spec.js` asserting launch, editing, document export, and rendering for all 8 apps.

## [0.5.0] — 2026-11-10 — Study & Life tools

### Added

- **Timetable (Stundenplan):** weekly and biweekly (A/B) course grid with lecture, tutorial, lab and
  seminar types; rooms, lecturers, colors, and semester date ranges; lecture-free periods and
  holidays; "Now & Next" card and desktop widget; automatic Calendar sync via
  `~/.config/timetable-snapshot.json` overlay; links to Notes folders, Task projects and Flashcard
  decks; attendance tracking per course session; and `.ics` / JSON timetable import and export.
- **Grade Tracker (Notenrechner):** German 1.0–5.0 academic grading scale (with 0.3/0.7 steps; 4.0
  pass mark) with ECTS-weighted average calculation, plus alternative scales (percentages, US GPA,
  UK honours classes, Swiss 6–1, Austrian 1–5); semester dashboard chart, module statuses (planned,
  in progress, passed, failed), attempts tracking and retake planning; partial module grades (exam,
  project, homework weights); and interactive What-If scenario calculator.
- **Flashcards:** decks and subdecks with rich Markdown, syntax-highlighted code blocks, and KaTeX
  math (`$…$`, rendered to CSP-clean MathML); card types: basic, basic + reversed, cloze deletion
  (`{{c1::...}}`), and type-the-answer; modern FSRS spaced repetition scheduler with keyboard-only
  study sessions (1–4, Space), retention forecast chart, review heatmap calendar, and
  hardest-cards inspector; cram mode and custom tag study; CSV/TSV and JSON import/export; and Anki
  `.apkg` deck import powered by `fflate` and `sql.js`.
- **Exam & Study Planner:** exam countdown cards with rooms, module links, and topic checklists;
  automatic study plan generator distributing exam preparation tasks across remaining study days
  into Tasks; and readiness scores based on checklist progress and linked flashcard retention.
- **Habits:** daily, weekday, or N-per-week habits with yes/no, count, or duration goals; check-in
  from within the app, desktop widget, command palette, and terminal (`habit done <name>`); current
  streaks, best streak, completion rates, and GitHub-style yearly heatmaps; scheduler reminders and
  rest-day skipping without streak penalties.
- **Journal:** daily rich-text Markdown entries with 5-point mood rating, tags, and embedded photos
  from the VFS; calendar view with mood dots, "On this day" historical entries, search, writing
  prompts (English and German), and word count stats; whole-journal AES-GCM password encryption via
  `ctx.crypto` with automatic inactivity lock.
- **Budget:** multi-account management (cash, bank, savings), income/expense/transfer transactions
  with categories, tags, and recurring rules (rent, subscriptions); monthly category budget
  allowances with visual progress bars and warnings; donut category breakdowns, monthly income vs
  expense bars, and net balance charts; CSV transaction import with column mapping and CSV export;
  localized `Intl` currency formatting (EUR default); savings goals and expense splitting calculator.
- **Calculator:** multi-mode calculator with shared expression parser: Standard and Scientific modes
  (trigonometry in deg/rad, logarithms, powers, factorials, memory, parentheses, history tape);
  Programmer mode (side-by-side binary, octal, decimal, hexadecimal displays, 8/16/32/64-bit word
  sizes, signed/unsigned modes, bitwise operations, and interactive 64-bit clickable bit grid);
  Graphing mode (canvas plotting of multiple functions, pan/zoom, value tracing, numerical root and
  intersection finder); Equation solver and Matrix operations (determinant, inverse,
  multiplication, transpose); and Statistics mode (mean, median, standard deviation, linear
  regression).
- **Unit Converter:** 16 measurement categories (length, area, volume, mass, temperature, time,
  speed, pressure, energy, power, angle, data sizes with SI `kB` vs IEC `KiB` distinction, data
  rate, frequency, fuel economy, cooking); two-way live conversions, favorite pairs, and history;
  number base conversions and Roman numerals.
- **Clock:** World Clock with customizable cities and timezones via `Intl`, analog and digital
  clocks; scheduler-backed alarms, multiple simultaneous named timers with sound, and precision
  stopwatch with laps and export; time-zone meeting planner across multiple international locations.
- **Password Generator & Vault:** customizable password generator with length, symbol sets, entropy
  estimation, and English/German passphrase generation from bundled wordlists; 30-second clipboard
  auto-clear; master-password AES-GCM encrypted vault (`ctx.crypto`) with auto-lock, categories, and
  search; RFC 6238 TOTP two-factor authenticator with animated countdown; local password security
  health check (weak, reused, and stale passwords); and CSV import/export.
- **Bookmarks & Reading List:** bookmark collections with tags, notes, and zero-network
  letter-avatar fallback; browser HTML bookmarks import and export; reading list with read/unread
  tracking.
- **Clipboard Manager:** automatic clipboard history tracking with search, pinned items,
  single-click paste, clear history, and automatic exclusion of sensitive vault passwords; snippet
  manager with dynamic variable substitution (`{{date}}`, `{{clipboard}}`).

## [0.4.0] — 2026-11-10 — Productivity core

### Added

- **Nexus Notes:** Markdown notes stored in `Documents/Notes` with YAML front-matter, CodeMirror 6
  editor (edit, split and live-preview modes with synchronized scrolling), formatting toolbar,
  GitHub-flavored Markdown with footnotes, interactive task-list checkboxes, syntax-highlighted code
  blocks, **math rendering via KaTeX** (`$…$` and `$$…$$`, rendered to CSP-clean MathML), pasted and
  dropped VFS images, nested folders with drag-and-drop, tags, favorites, full-text search with date
  and tag filters, `[[Wiki links]]` with autocomplete and backlinks panel, force-directed Canvas
  **Graph view**, daily notes and templates, outline and reading-time inspector, checklist-to-Task
  promotion, per-note AES-GCM password encryption with auto-lock, and `.md`/`.html`/`.zip`/`.json`
  import and export.

- **Tasks:** projects with colors and sections, Inbox, nested subtasks, 4 priority levels, due dates
  and times, recurring tasks and scheduler reminders, attachments and note links, bilingual natural
  language **quick add** in English and German (`!1 #Uni @deepwork tomorrow 14:00 every week`), List
  view (grouped by section/date/project/priority), **Kanban** board with drag-and-drop and WIP
  limits, Today/Upcoming/Overdue and 2-week Calendar views, saved filters, completion sound with
  undo, "Today's tasks" desktop widget, and productivity statistics.
- **Calendar:** Day, Week, Month, Year and Agenda views with mini-month navigator and ISO week
  numbers; pointer drag-to-create, drag-to-move and drag-edge-to-resize on the 24-hour time grid;
  multiple calendars with colors and visibility toggles; full recurrence rules with single-instance
  (`EXDATE`/overrides) and "this and following" series splitting; multiple reminders per event;
  toggleable overlays for **Tasks with due dates**, **University Timetable** and **German public
  holidays** (computed locally by federal state, including Hesse and Easter-based holidays); natural
  language quick add; and RFC 5545 `.ics` import and export (`VEVENT`, `RRULE`, `EXDATE`, `VALARM`).
- **Focus:** Pomodoro timer (configurable work, short break, long break and rounds) and count-up
  **Flow mode** with circular ring UI and compact mini-window toggle; task linking that logs
  completed focus minutes directly onto Tasks; **procedural 10-channel Web Audio ambient mixer**
  (rain, thunderstorm, white/pink/brown noise, café murmur, fireplace crackle, ocean waves, forest
  and 40 Hz gamma binaural tones) with saved mixes; automatic Do-Not-Disturb and window-level
  **distraction blocking** (blocks games and chosen apps during work sessions with a logged
  "I really need it" override); Focus Goal desktop widget; and 7-day focus statistics.

## [0.3.0] — 2026-11-09 — System apps

### Added

- **File Explorer:** browse your files in icon, list, details or column view; preview pictures,
  highlighted code, Markdown, audio, video and PDFs; rename, copy, cut, paste, drag and drop
  between apps or from your computer, tag files, undo the last file change, and restore from the
  Trash (which also empties old items automatically).
- **Terminal:** a real shell with tabs, history search (`Ctrl+R`), tab completion, pipes (`|`),
  redirection (`>`, `>>`, `<`), `&&`/`||`, variables, aliases, `~/.nexusrc`, 47 built-in commands
  including `nexusfetch`, plus commands registered by apps.
- **Nexus Edit:** tabbed code and text editor on CodeMirror 6 with syntax highlighting, side-by-side
  Markdown preview, regex find and replace, multiple cursors, go to line, automatic draft recovery
  across reloads, and unsaved-changes protection on close.
- **Settings:** 14 pages covering Personalization, Desktop & Dock, Windows, Notifications,
  Shortcuts (rebind any shortcut), Language & Region, Profiles & Lock, Storage, Apps, Privacy,
  Accessibility, Backup & Restore, Updates and About (with full changelog and bundled library/font
  licenses), plus instant search and `@` deep links from the command palette.
- **System Monitor:** live Processes (per-window activity, DOM size and End task), Performance
  graphs (FPS, frame time, JS heap, DOM nodes, animation loops and workers), Storage breakdown,
  filterable System Log with export, and Network activity log.
- **App Center:** browse built-in apps by category with code size, permissions, bundled screenshots
  and changelogs; uninstall apps to hide them everywhere (and optionally clear their data) or
  reinstall them any time.
- **Help:** searchable user guides in English and German plus per-app help pages; press `F1` in any
  app to jump straight to its documentation.

## [0.2.0] — 2026-10-16 — Shell

### Added

- A real desktop: boot screen with live progress, lock and login screens (PIN, switch profile,
  guest profile that wipes itself on log out), desktop icons from your Desktop folder, 6 live
  wallpapers plus gradients, your own pictures and slideshows.
- Windows you can drag, resize, snap to halves/thirds/quarters (also from a layouts menu on the
  maximize button), minimize into the dock, spread over workspaces, and find again in the
  overview or with the Alt+` switcher. Everything comes back after a reload.
- Dock with running dots, badges, previews and magnification; top bar with clock, volume,
  notifications and profile menu; launcher (`Ctrl+Space`); command palette (`Ctrl+K`) with
  commands, files, settings, a calculator and live theme preview.
- Notification center with quick settings (Do not disturb, theme, battery saver, volume, Focus,
  screenshot, lock).
- Desktop widgets: clock (digital, analog, world), calendar, system status, quick note (saved as
  a file), Pomodoro, countdown and an app launcher. Apps can add their own.
- System dialogs for apps: open and save files in Nexus, pick colors, choose an app ("Open with…").
- Hold `Ctrl+/` to see every keyboard shortcut available right now.
- On phones: full-screen windows, an app bar (Apps, Home, Switcher), swipe up for the switcher
  and down for notifications, long-press for context menus.
- A Welcome window with a short tour on first start.

## [0.1.0] — 2026-10-15 — Kernel & services

### Added

- The engine every app will run on: app registry and lifecycle, crash protection per window
  ("This app stopped working" with Restart and Copy report), intents ("Open with…").
- Your data stays in the browser in a real file system (folders, trash, tags, search, import and
  export as zip), with automatic upgrades of saved data between versions.
- Local profiles with an optional PIN, 8 themes (Neon Night, Synthwave, Matrix, Blade, Deep Ocean,
  Arctic Light, Paper, High Contrast) with accent color, text size, transparency and animation
  settings, and English/German that switch without reloading.
- Notifications with Do-not-disturb, reminders that survive restarts ("While you were away"),
  fast fuzzy search over apps, commands, settings and files, synthesized UI sounds, clipboard
  history, achievements and XP levels.
- Full backup and restore of a profile as one `.nexus-backup` file, optionally password-encrypted.
- If IndexedDB is blocked, Nexus says so and falls back to limited storage instead of failing.

## [0.0.0] — 2026-10-15 — Foundation

### Added

- Installable Progressive Web App: works offline after the first visit and shows an
  "Update available — reload" notice when a new version is deployed.
- **Nexus Lite:** the whole OS as one `nexus-lite.html` file that runs by double-click, without a server.
- Start screen showing version, build date, edition, online/offline state, background-worker status
  and whether the browser keeps your data persistently. English and German.

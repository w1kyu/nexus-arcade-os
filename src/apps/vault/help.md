# Password Vault & Generator

Master-password AES-GCM encrypted vault, password and passphrase generator, RFC 6238 TOTP authenticator, and local security audit.

## Features

- **Master Password Encryption**: Protect all credentials with AES-GCM-256 and PBKDF2 key derivation. Nobody can recover a forgotten master password.
- **Auto-Clearing Clipboard**: When copying sensitive passwords, the system clipboard is emptied after 30 seconds. Firefox and Safari do not allow that; there, Nexus tells you that the entry is still in the clipboard.
- **Password & Passphrase Generator**: Generate random high-entropy passwords or memorable 4-word passphrases in the language of Nexus (English or German).
- **RFC 6238 TOTP Authenticator**: Built-in two-factor authentication (2FA) with live 30-second token refresh and countdown timers.
- **Local Security Health Audit**: Detects reused, weak, and stale (> 180 days) passwords entirely within your browser without sending data over the network.

# Password Manager (密码管家)

A fully **offline**, **open-source** password / account / memo manager built with uni-app + TDesign.
No backend, no cloud, no telemetry — all data is encrypted and stored **locally on the device**.

> Current version: **1.0.0**. License: **Apache License 2.0**.

## Why another password manager?

Most password managers push your vault to a vendor cloud. This one does the opposite:

- **Zero network.** The app never makes an outbound request. Everything lives on-device.
- **Zero trust in a server.** Your master password and derived keys never leave the device.
- **Open & auditable.** The full crypto layer (`src/core/crypto.js`) is plain, dependency-light JavaScript you can read and verify.

## Features

- **Local encrypted vault** — Two-tier AEAD cascade: `plaintext → AES-256-GCM(K_AES) → SM4-CTR(K_SM4) + HMAC-SM3`. The Vault Encryption Key (VEK) is wrapped by a Key Encryption Key derived from your master password via PBKDF2-SHA256. The master key never leaves the device.
- **Multiple entry types** — Accounts / passwords, free-form memos, and TOTP one-time codes (Google Authenticator compatible, RFC 6238).
- **Offline recovery phrase** — A BIP39-style 24-word mnemonic that reconstructs the VEK and SM2 keypair on a new device or after a forgotten master password. The plaintext phrase is **never persisted**.
- **Biometric unlock** — Fingerprint / FaceID (App builds; falls back gracefully elsewhere).
- **Security policy** — Auto-lock, timed clipboard clearing, and a brute-force self-wipe policy.
- **Password toolkit** — Strong password generator, strength checker, and a health report that flags weak / reused passwords.
- **Audit log** — Locally records sensitive operations (export, import, recovery-phrase view, etc.).
- **Backup & restore** — Three ways to protect your data: encrypted export (`.enc`), the BIP39 offline recovery phrase, and plain-text JSON import/export. (Code is complete; the App-side file import/export UI is disabled by default due to Android 10+ Scoped Storage constraints. H5 export is unaffected — see the comments in `src/pages/backup/backup.vue`.)

## Tech Stack

| Layer | Choice |
|---|---|
| Framework | uni-app (Vue 3, CLI mode) + Vite |
| UI | TDesign for uni-app |
| Crypto | `@noble/ciphers`, `@noble/hashes`, `sm-crypto` (national SM2/SM3/SM4) |
| QR codes | `qrcode-generator` |
| Tests | Vitest |

## Build & Run

```bash
npm install

# H5 (web)
npm run dev:h5       # dev server
npm run build:h5     # production build

# App (Android / iOS — requires HBuilderX or the uni-app CLI)
npm run dev:app
npm run build:app

# Unit tests
npm test
```

> Note: precise local notifications rely on native plugins; outside an App context they degrade to in-app polling reminders.

## Project Layout

```
src/
├── core/          # crypto, BIP39 mnemonic, TOTP, password generator, strength checker
├── services/      # vault store, entry service, audit log
├── pages/         # all screens (vault, entry, backup, settings, ...)
├── components/    # shared UI (totp item, etc.)
└── utils/         # file IO, guards, debug, ui helpers
```

## Security Notes

- **Two-tier AEAD.** Outer SM4-CTR is authenticated by an HMAC-SM3 tag; inner AES-256-GCM provides a second authenticated layer. Compromise of one algorithm alone does not expose plaintext.
- **Key derivation.** VEK is wrapped by a KEK derived from the master password via PBKDF2-SHA256. (The code marks Argon2id as the recommended production upgrade; see `src/core/crypto.js` §6/§7.)
- **Recovery phrase is master-key-equivalent.** Anyone with the 24 words can rebuild the vault. Never screenshot it or store it in the cloud.
- **Self-wipe.** Repeated failed unlock attempts trigger a local wipe of the vault.

## License

Released under the **Apache License 2.0**. See [LICENSE](./LICENSE).

Third-party component attributions are listed in [NOTICE](./NOTICE).

## Disclaimer

This software is provided "as is", without warranty of any kind. **If you forget your master password AND lose the recovery phrase, the data is permanently undecryptable.** You alone are responsible for keeping your master password and offline recovery phrase safe.

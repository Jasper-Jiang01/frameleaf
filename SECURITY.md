# Security Policy

## Security Model

`uitune` is a local-only development tool designed with strict defaults:

1. **Loopback-only by default**: The bridge binds to `127.0.0.1` unless `--host` is explicitly passed for LAN mobile device QR pairing.
2. **Local upstream target guard**: `--url` only proxies `localhost`, `127.0.0.1`, or `[::1]` dev servers, preventing open-proxy or SSRF misuse.
3. **Per-session authentication token**: Every bridge session generates a random cryptographic token (`X-Uitune-Token` / `UITUNE_BRIDGE_TOKEN` / LAN pairing token) required for source writeback and mutating endpoints.
4. **Project-root path containment**: All file reads and minimal-diff writebacks resolve `realpath` boundaries inside the target project directory, blocking `..` traversal and symlink escapes.
5. **Dev-only injection**: `uitune/vite` sets `apply: 'serve'`, shipping **0 bytes** in production bundles.

## Reporting a Vulnerability

If you discover a security issue (such as token bypass, XSS in the inspector/panel, WebSocket hijack, or path traversal in `scripts/bridge.mjs`):

- Please **do not** open a public GitHub issue with exploit details.
- Report it privately via **GitHub Security Advisories** on https://github.com/Jasper-Jiang01/uitune/security/advisories/new.
- Include reproduction steps and the affected version/commit. We aim to acknowledge reports within 72 hours.

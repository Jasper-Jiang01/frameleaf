# Security Policy

## Preview Sandbox Model
Frameleaf opens untrusted HTML, CSS, Vue, and React projects inside the browser using two strict iframe sandboxes:
1. **Visual Editing Canvas**: `sandbox="allow-same-origin"` (scripts are completely disabled).
2. **Interactive Preview**: `sandbox="allow-scripts"` (opaque origin, no `allow-same-origin`, no access to host cookies/localStorage/DOM, zero third-party CDN execution).

## Reporting a Vulnerability
If you discover a sandbox escape, XSS vulnerability, or path traversal issue (including in `scripts/bridge.mjs`):
- Please **do not** open a public issue with exploit details.
- Report it privately via GitHub Security Advisories on this repository.
- Include reproduction steps and the affected commit/version. We aim to acknowledge reports within 72 hours.

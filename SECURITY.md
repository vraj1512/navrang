# Security Policy

## Supported versions

Security fixes are applied to the latest commit on the `main` branch. Older commits, forks, and third-party deployments are not separately maintained.

| Version | Supported |
| --- | --- |
| Latest commit on `main` | Yes |
| Older commits and forks | No |

## Reporting a vulnerability

Please report security issues privately. Do not open a public GitHub issue, pull request, or discussion for a vulnerability.

GitHub private vulnerability reporting is enabled on this repository. Open the repository Security tab and select "Report a vulnerability", or open a private Security Advisory from the same tab. Reports stay private to the maintainers until a fix is released and you agree to disclosure.

Please include:

- A short description of the issue and its impact.
- The affected component, endpoint, or file.
- Clear reproduction steps or a proof of concept.
- Any conditions required to reproduce it.
- A suggested fix if you have one.

Do not include real customer data, employee data, production credentials, access tokens, or other secrets in your report. If you find a live secret, stop and report its location only, without reproducing the value.

## Scope

In scope:

- Authentication, sessions, authorization, and firm-level data isolation.
- Billing, invoice, inventory, and ledger integrity.
- The public customer portal and order tracking.
- File uploads, exports, printing flows, and the print bridge.
- Payment and messaging webhook handling.
- The API, web client, PWA, and companion components in this repository.

Out of scope:

- Volumetric denial-of-service or traffic flooding.
- Reports that require physical access to a device or an already compromised account.
- Social engineering.
- Issues in third-party services or dependencies that have no exploitable path in this code. Please report those upstream.
- Automated scanner output without a reproducible finding and a plausible impact.
- Public information such as version numbers, framework banners, or documentation.

## Response expectations

This project is maintained on a best-effort basis, so responses are best effort and no response or fix timeline is promised. We aim to acknowledge a complete report, ask for clarification when needed, and confirm when a fix is released. Please allow reasonable time for investigation before public disclosure. We are happy to credit reporters who wish to be named.

## Secrets and repository hygiene

We do not accept secrets in commits. Secret scanning and push protection are enabled on this repository, so a commit containing a recognised credential is blocked before it reaches the branch. Never commit real credentials, tokens, keys, customer records, or production configuration. Use the example environment files and placeholder values for local setup.

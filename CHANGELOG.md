# Changelog

All notable changes to CheckMate will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

See [Upgrading from 1.0.0](docs/DEPLOYMENT.md#upgrading-from-100) before you update.

### Changed

- There are no default passwords or secrets anymore. PocketBase refuses its first start, and the app every start, without `PB_ADMIN_EMAIL` and `PB_ADMIN_PASSWORD`
- The demo account exists only when `DEMO_USER_EMAIL` and `DEMO_USER_PASSWORD` are set, and visitors are signed in by the server
- AI and web research keys are encrypted with `PROVIDER_KEY_SECRET` and are no longer sent to the browser. Existing keys are moved at the first start
- AI services on a local network need `RELAY_TOKEN_SECRET`

### Security

- Stricter PocketBase access rules for every collection, with a migration for existing databases
- Operations with admin rights check the caller's session with PocketBase first
- Database setup runs only when the server starts; `/api/setup` is gone

### Removed

- "Sync with Template" from the run list menu, the run list bulk bar, and the dashboard menu. It reported success without changing the run (#49).
- `POST /api/checklists/[id]/sync` now answers `410 Gone` with code `RUN_SYNC_REMOVED` to every signed-in caller. Anonymous callers still get `401`.
- The `isSynced` field from run API responses (`GET` and `POST /api/checklists`, `GET` and `PUT /api/checklists/[id]`), and the "Modified" run badge that read it. New runs no longer write it. The database column stays until a later migration drops it; the forthcoming migration map (#31) lists it under `MAP:case:never-written`.

### Fixed

- The step toggle, `GET`, `PUT`, and `DELETE /api/checklists/[id]` (run rename and delete), and the run print page answered the run owner with 404 since `c53d6ea` (#53).
- A failed step toggle shows "Couldn't mark this step complete." with Retry under the step and announces nothing. Before, the run page announced "marked as complete" whether or not the toggle saved.
- Collaborators can open shared templates once they accept the invitation

## [1.0.0] - 2025-01-15

### Added

- Initial release of CheckMate
- Checklist blueprint creation and management
- Nested checklist references (blueprints within blueprints)
- Collaboration with configurable permissions (viewer, editor, admin)
- Progress tracking across checklist instances
- Public template discovery and search
- Dark/light theme support with customizable color themes
- Responsive design for desktop and mobile
- PocketBase backend with SQLite storage
- Docker deployment support
- Cloudflare Tunnel integration for homelab deployments
- Real-time updates via PocketBase subscriptions
- Export/import functionality for templates
- Workspace organization for templates

# Local-First Persistence with Private GitHub Gist Sync

All **Inquiry** records, answers, citations, reading positions, and search history are stored locally in the browser (`localStorage` / `IndexedDB` abstraction) for instant offline-capable reads and writes, then synchronized bidirectionally to a user-owned **Secret GitHub Gist** (`med-atlas-sync.json`) using a GitHub Personal Access Token scoped solely to `gist`.

## Considered Options

- **Supabase (Shared Free-Tier Project)**: Rejected because the user's Supabase organization is already at ~78% of its 5 GB monthly egress cap; adding another app risks shared quota exhaustion.
- **Local-only with manual JSON Export/Import**: Rejected because it fails seamless cross-device study between laptop and phone.

## Consequences

- Zero hosting cost, zero Supabase egress impact, and full offline resilience during clinical rotations.
- Two-way sync merges records by `id` and `updated_at` timestamp on page load, tab focus, and after local mutations.
- Single-user personal token model (not multi-tenant auth); users should only enter their `gist`-scoped token on personal devices and can revoke it anytime on GitHub.

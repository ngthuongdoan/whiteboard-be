# Yjs Canvas Schema

Authoritative root shape:

- `meta`: `Y.Map`
- `layers`: `Y.Map`
- `strokes`: `Y.Map`
- `pixels`: `Y.Map`

Rules:

- No UI-only or derived values are stored in Yjs.
- Awareness data is ephemeral and never persisted.
- Pixel updates should use flat keys for hot paths.
- Apply batch updates when possible for write-heavy flows.

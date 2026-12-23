# Client-Side Hybrid Search and Query Routing

Search runs completely on the client over Markdown **Lesson** files declared in `data/catalog.json`, lazily fetching and indexing paragraphs (`paragraph_id`, `heading_path`, normalized Vietnamese text, and medical synonym expansion) with caching in `localStorage` / memory.

## Considered Options

- **Backend Vector Database + Embedding API**: Rejected due to recurring token/hosting costs and static GitHub Pages deployment constraints.
- **Title-only substring filter**: Insufficient for passage-level retrieval, diacritic-insensitive matching, typo tolerance, and query intent routing.

## Consequences

- Zero API token cost and sub-100ms query response once indexed.
- Supports Vietnamese with/without diacritics, mild fuzzy typo tolerance, Vietnamese–English medical abbreviations/synonyms, and automatic routing across Type A (Direct Navigation), Type B (Passage Search), Type C (Multi-Lesson Question), and Type D (Cross-Subject Question).
- Exact passage navigation uses deterministic DOM `data-pid` paragraph anchors rendered by the Markdown parser.

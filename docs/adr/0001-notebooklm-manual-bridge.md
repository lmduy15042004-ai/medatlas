# Use Manual Bridge Behind KnowledgeProvider for NotebookLM

Personal Google accounts do not have an official public Q&A API for NotebookLM (`gemini.google.com/notebook/...`), and scraping session cookies violates terms and breaks unpredictably. We implement a Manual Bridge behind the `KnowledgeProvider` interface: submitting an **Inquiry** saves it as `pending`, copies the question, opens the linked NotebookLM notebook, and lets the user paste back the verified answer and citations.

## Considered Options

- **NotebookLM Enterprise API**: Requires paid Google Cloud setup and a backend proxy, disproportionate for single-user study.
- **Unofficial cookie/session scraping**: Fragile and violates authentication boundaries.
- **Swap in a generic LLM API**: Rejected to preserve academic integrity and avoid mislabeling non-NotebookLM responses.

## Consequences

- Zero API token cost and zero authentication breakage.
- The `KnowledgeProvider` interface keeps the UI and storage decoupled so an official API adapter can replace the Manual Bridge later without rewriting the app.

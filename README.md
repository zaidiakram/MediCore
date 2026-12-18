# MediCore – Hospital Management Platform

Educational project. Synthetic (fake) data only.

## Folders
| Folder | Purpose | Tech |
|---|---|---|
| frontend/ | User interface for every role | Next.js, TypeScript, Tailwind |
| backend/ | Main REST API, all business rules | Node.js, Express |
| python-service/ | Analytics, reports, AI | Python, FastAPI |
| database/ | Migrations and seed data | PostgreSQL |
| docs/ | Diagrams, decisions, reports | Markdown |

## Data ownership
- PostgreSQL is the single source of truth.
- Only backend writes clinical data.
- python-service only reads data for reports.
- frontend talks only to backend, never to the database.
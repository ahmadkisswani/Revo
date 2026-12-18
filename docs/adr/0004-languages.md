# 0004: Two languages from the start, with codes instead of sentences

**Status:** accepted

## Context

Revo is global and starts in the Arab world. Adding right-to-left support late means rewriting every layout.

## Decision

- The shared schemas and the API return stable codes for field errors (`email.invalid`, `email.taken`), never sentences. Each client translates them.
- The web app has its own small dictionary per language (English, Arabic) and no i18n library. A missing key is a type error.
- Layout uses logical CSS properties (`inline-start`, `inline-end`), so switching `dir` to `rtl` mirrors the whole app.
- Arabic text uses IBM Plex Sans Arabic. Archivo has no Arabic letters.
- Email and password inputs stay left-to-right in both languages.
- The language follows the browser on first visit, and the person's choice is remembered.

## Consequences

- A third language is one new dictionary file.
- API clients other than the web app must translate codes themselves. The problem `title` and `detail` fields stay in English for developers.

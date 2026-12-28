# Changelog

## 0.4.0

- Choose agents from Magpie’s detected list in a bilingual, theme-aware settings page.
- Support Responses, Chat Completions and Gemini alongside Anthropic Messages.
- Validate Codex and OpenCode JSON and SSE round trips through an isolated gateway.

## 0.3.0

- Add a bilingual Magpie page for mapping previews, settings and opt-in redacted trace replay.
- Add semantic aliases while keeping legacy mapping as the default.
- Restore calls in SSE events with no explicit event name.
- Test collisions, history-only input, Unicode digests, trace privacy and strict local upstream round trips.

## 0.1.0

- Initial Anthropic Messages middleware with deterministic name shortening and request-scoped restoration.

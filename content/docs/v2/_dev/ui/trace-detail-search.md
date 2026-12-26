---
title: Search Within a Trace
description: Search for and highlight spans in the trace detail timeline.
weight: 2
---

Use the search field in the trace header to find and highlight matching spans
in the trace timeline. Searching does not filter the timeline. Use the
**Focus on matches** control to collapse the trace to paths leading to
matching spans.
Text matching is case-insensitive and uses substrings. Span IDs require exact
matches.

The search checks the following fields:

- Service name
- Span name (displayed as operation name when legacy Jaeger terminology is enabled)
- Span attributes and values (displayed as tags when legacy Jaeger terminology is enabled)
- Resource attributes (displayed as process tags when legacy Jaeger terminology is enabled)
- Event attributes (displayed as log fields when legacy Jaeger terminology is enabled)
- Exact span ID
- OTLP-derived searchable attributes, when present: `span.kind`, `error`,
  `otel.status_code`, `otel.status_description`, `otel.scope.name`,
  `otel.scope.version`, and `w3c.tracestate`

## Search syntax

### Separate terms

Separate terms with whitespace. For example, `auth timeout` matches spans that
contain either `auth` or `timeout`.

### Quoted phrases

Use double quotes to preserve spaces in a phrase. For example,
`"tools/call failed"` matches the complete text inside the quotes.

### Key/value matches

Use `key=value` to search an attribute's `key=value` text. The term matches as
a substring, not as an exact equality test. For example,
`http.status_code=5` matches values such as `500` and `503`.

### Exclusions

Prefix a term with `-` to exclude attributes whose keys contain that text. For
example, `http -db.statement` matches spans with positive `http` matches while
excluding attributes with keys that contain `db.statement`.

Exclusions only narrow attribute matches. An exclusion without a positive term,
such as `-db.statement`, matches nothing.

For OTLP traces, an error status is searchable as `error=true`, even when
the span does not contain an explicit `error` attribute.

---
title: Search Traces
description: Find traces using services, span names, attributes, time, duration, and limits.
weight: 1
---

Open the Jaeger UI Search page to find traces. You can narrow the search by
service, span name, attributes, time range, duration, and result limit.

## Search fields

- **Service**: Select the service that emitted the traces.
- **Span Name**: Restrict results to a named span.
- **Attributes**: Find traces that contain matching span or resource attributes.
- **Lookback**: Choose a relative time range. Select **Custom Time Range** to
  specify exact **Start Time** and **End Time** values.
- **Min Duration** and **Max Duration**: Filter spans by duration.
- **Limit**: Limit the number of returned traces.

Search conditions are matched against span data, and Jaeger returns the
complete trace when each condition matches at least one span. For multiple
conditions, the storage backend determines whether they must match the same
span or may match different spans. Min Duration and Max Duration apply to
individual span durations, not the overall trace duration.

Each result summarizes the trace with its root service and span name, start
time, duration, and number of spans. Select a result to open the trace detail
page and inspect its timeline.

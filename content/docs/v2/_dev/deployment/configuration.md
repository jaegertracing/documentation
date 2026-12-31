---
title: Configuration
description: The YAML configuration file, its pipeline and the extensions it declares.
aliases: [../configuration]
hasparent: true
weight: 1
---

{{< warning >}}
We are currently working on expanding this section with more details. [Examples of working configuration files](https://github.com/jaegertracing/jaeger/tree/main/cmd/jaeger) can be found in the Jaeger repository. In the future the documentation for all configuration properties will be [auto-generated](https://github.com/jaegertracing/jaeger/issues/6186).
{{< /warning >}}

## Introduction

Jaeger can be configured via a YAML configuration file that uses the same format as the [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/configuration/). The configuration defines the main ingestion pipeline as a collection of **receivers**, **processors**, **connectors**, and **exporters**. Jaeger implements many of these components, but also a number of **extensions** that provide Jaeger's unique capabilities.

```shell
jaeger --config config.yaml
```

### Configuration Examples

[Examples of working configuration files][cmd-jaeger] are available in the Jaeger GitHub repository:
  * `config-{storage}.yaml` are examples of running Jaeger as `collector` role with different storage backends.
  * `config-query.yaml` is an example of running Jaeger in a standalone `query` role (with UI).
  * `cmd/jaeger/internal/all-in-one.yaml` is bundled in the Jaeger binary for `all-in-one` role.
  * Other examples demonstrate additional features like SPM, tail sampling, adaptive sampling, etc.

### Environment Variables

Jaeger v2 can only be configured via a config file, it does not recognize environment variables in the same way as Jaeger v1 used to do. However, the format of that YAML config does allow referring to environment variables, which provides some additional flexibility when needed. For example, in the config snippet below the hostname is `localhost` by default but it can be overwritten via `JAEGER_LISTEN_HOST` environment variable, which is useful when running Jaeger in a container and it needs to be `0.0.0.0`:

```yaml
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: "${env:JAEGER_LISTEN_HOST:-localhost}:4317"
      http:
        endpoint: "${env:JAEGER_LISTEN_HOST:-localhost}:4318"
```

One category of environment variables that Jaeger v2 does recognize automatically is those that control the behavior of the OpenTelemetry Go SDK, such as `OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318`.

### Config Overrides

Another way to override certain config values is by passing them via `--set` command line flags:

```sh
--set=receivers.otlp.protocols.grpc.endpoint=0.0.0.0:4317
```

This can be handy when running the `all-in-one` role that relies on a built-in config.

## Extensions

### Jaeger storage

`jaeger_storage` extension is responsible for configuring all storage backends used by other parts of Jaeger. It may appear strange that we need it, considering that a typical pattern in the OpenTelemetry Collector is to have distinct exporters for any specific destination. However, the OpenTelemetry Collector is primarily concerned with writing data, while Jaeger also allows to read the data via UI and query APIs, so we need a mechanism to share the storage configuration across different components. The `jaeger_storage` extension achieves that.

Here is an example of how to configure the extension:

```yaml
jaeger_storage:
  backends:
    some_trace_storage:
      memory:
        max_traces: 100000
  metric_backends:
    some_metrics_storage:
      prometheus:
        endpoint: http://prometheus:9090
        normalize_calls: true
        normalize_duration: true
```

In this example:
  * `backends` is a dictionary of backends for tracing data
  * `metric_backends` is a dictionary of backends for metrics
  * `some_storage` and `some_metrics_storage` are some names given to certain backends that can be referenced from other components
  * `memory` is a type of the backend, in this case in-memory storage
  * `prometheus` is a type of the backend, in this case Prometheus-compatible remote server

### Jaeger query

`jaeger_query` extension is responsible for running HTTP and gRPC servers that expose trace query APIs and the UI frontend. In the future the configuration documentation will be [auto-generated](https://github.com/jaegertracing/jaeger/issues/6628) from the schema. Meanwhile, please refer to [config.go][jaegerquery-config.go] as the authoritative source.

Here's an example of how to configure the extension:

```yaml
jaeger_query:
  storage:
    traces: some_trace_storage
    metrics: some_metrics_storage
  base_path: /
  ui:
    config_file: /etc/jaeger/ui-config.json
    log_access: true
  grpc:
    endpoint: 0.0.0.0:16685
  http:
    endpoint: 0.0.0.0:16686
```

Of note here is the `storage` section, which references by name the storage backends configured in the `jaeger_storage` extension.

#### Clock Skew Adjustment

Jaeger backend combines trace data from applications that are usually running on different hosts. The hardware clocks on the hosts often experience relative drift, known as the [clock skew effect](https://en.wikipedia.org/wiki/Clock_skew). Clock skew can make it difficult to reason about traces, for example, when a server span may appear to start earlier than the client span, which should not be possible. `jaeger_query` extension implements a clock skew adjustment algorithm ([code][clockskew.go]) to correct for clock drift, using the knowledge about causal relationships between spans. All adjusted spans have a warning displayed in the UI that provides the exact clock skew delta applied to their timestamps.

Sometimes these adjustments themselves make the trace hard to understand. For example, when repositioning the server span within the bounds of its parent span, Jaeger does not know the exact relationship between the request and response latencies, so it assumes they are equal and places the child span in the middle of the parent span (see [issue #961](https://github.com/jaegertracing/jaeger/issues/961#issuecomment-453925244)).

The `jaeger_query` extension supports a configuration property that controls how much clock skew adjustment should be allowed.

```yaml
extensions:
  jaeger_query:
    max_clock_skew_adjust: 30s
```

 Setting this parameter to zero (`0s`) disables clock skew adjustment completely. This setting applies to all traces retrieved from the given query service. There is an open [ticket #197](https://github.com/jaegertracing/jaeger-ui/issues/197) to support toggling the adjustment on and off directly in the UI.

#### Maximum Trace Size

A trace with a very large number of spans can make the query service run out of memory when it is retrieved (see [issue #1051](https://github.com/jaegertracing/jaeger/issues/1051)). The `jaeger_query` extension supports a configuration property that limits the number of spans it returns for a single trace.

```yaml
extensions:
  jaeger_query:
    max_spans_per_trace: 10000
```

The default is 100000 spans. The value must be greater than `0`, unless the feature gate `jaeger.query.requireMaxSpansPerTrace`, which is enabled by default, is disabled: an explicit `0` then means that there is no limit. When a trace has more spans than the limit, the query service returns only the first `max_spans_per_trace` spans, in the order in which the storage backend returned them, and adds a warning to the first of these spans, for example `trace has more than 10000 spans, showing first 10000 spans only`. The UI shows this warning in the span details.

The limit applies to requests that return full traces: traces retrieved by ID, including those found in the archive storage, and API searches that return full traces. Search in the UI and in the MCP server uses trace summaries instead, which the limit does not apply to. If the storage backend cannot compute summaries itself, the query service can still load full traces to build them.

The limit also does not apply when a request asks for raw traces (`rawTraces` in API v3, which the raw JSON link in the UI uses): the query service then returns the spans without merging, adjusting or limiting them.

When a single trace is retrieved by ID, the query service stops reading it from the storage backend once the limit is passed. In other requests the storage backend still reads whole traces, and the limit only caps what the query service keeps and returns.

This property replaces `max_trace_size`. Jaeger does not start with the old name unless the feature gate `jaeger.query.rejectLegacyMaxTraceSize` is disabled.

#### UI Base Path

Jaeger UI is normally served at the root of a host, e.g. `https://jaeger.example.com/`. In many deployments it is convenient to expose it under a URL prefix instead, e.g. `https://example.com/jaeger/`, so Jaeger can share a hostname with other services routed through a reverse proxy or ingress controller.

There are two independent prefixes involved:

* **External prefix**: what the browser sees in its address bar. There may be more than one - a single Jaeger instance can be exposed under several external prefixes simultaneously. This is configured at the proxy and Jaeger does not need to know about it: since v2.18.0 the UI detects the prefix from the browser's URL on each page load.
* **Internal prefix**: the path Jaeger itself registers its HTTP routes under (HTML page, static assets, REST API). Configured by the `base_path` setting. Default: `/`.

The proxy is responsible for reconciling the two: it may forward the path unchanged, strip the external prefix entirely, or rewrite it to a different internal value. Whatever it does, `base_path` describes the path **Jaeger sees**, not the path the browser sees. Set it to match the prefix the proxy actually forwards to Jaeger, and leave it at the default if Jaeger receives requests at the root.

The `base_path` setting must start with `/` and contain no `..` or duplicate slashes. A trailing `/` is allowed but stripped.

```yaml
extensions:
  jaeger_query:
    base_path: /jaeger
```

**Note**: The routing scenario where the proxy is rewriting the external prefix to a different internal one was previously impossible (issue [#5157](https://github.com/jaegertracing/jaeger/issues/5157)) and is now supported because the external prefix is no longer a backend concern.

**Example**: A working Docker Compose setup covering forward / strip / rewrite proxy routings ships in the repository at [`examples/reverse-proxy/`][reverse-proxy], with Apache httpd configs for each.

For background on the design, see [ADR-009][adr-009-ui-base-path-auto-detection.md].

#### UI Customization

Several aspects of the UI can be customized. Please refer to the dedicated [User Interface](../frontend-ui/) page.

### Remote sampling

`remote_sampling` extension is responsible for running HTTP/gRPC servers that expose the [Remote Sampling API](../../architecture/apis/#remote-sampling-configuration).

```yaml
remote_sampling:
  # You can either use file or adaptive sampling strategy in remote_sampling
  # file:
  #   path: ./cmd/jaeger/sampling-strategies.json
  adaptive:
    sampling_store: some_store
    initial_sampling_probability: 0.1
  http:
  grpc:
```

## Exporters

### Jaeger storage

`jaeger_storage_exporter` is a generic exporter that can be used to send data to any storage backend registered in the `jaeger_storage` extension. Sample configuration:

```yaml
jaeger_storage_exporter:
  trace_storage: some_trace_storage
  queue:
    num_consumers: 10
    queue_size: 100
```

A `queue` configured like this acknowledges spans as soon as they are enqueued, before the storage has written them. When the pipeline must not lose spans, the queue needs `wait_for_result: true` and the pipeline must not use the `batch` processor; see [Data Durability](../delivery-guarantees/).

## Connectors

### Jaeger storage

`jaeger_storage_exporter` can also be declared under `connectors:`. The collector then builds it as a traces-to-traces connector that writes spans to the storage backend exactly as the exporter does, and re-emits the spans the storage rejected terminally onto its output pipeline, so that any standard exporter can serve as a dead-letter sink. It accepts the exporter's `trace_storage`, `queue`, and `retry_on_failure` settings; an enabled `queue` must set `wait_for_result: true`. See [Data Durability](../delivery-guarantees/#dead-letter-pipeline-for-rejected-spans) for the pipeline shape and the [connector README][storageexporter-readme] for the configuration reference.

```yaml
connectors:
  jaeger_storage_exporter:
    trace_storage: some_trace_storage
    queue:
      wait_for_result: true
      sizer: bytes
      num_consumers: 1
      queue_size: 104857600
      batch:
        sizer: bytes
        flush_timeout: 200ms
        min_size: 1048576
        max_size: 4194304
```

## Processors

### Adaptive sampling

`adaptive_sampling` processor observes all the traces collected by Jaeger and dynamically calculates sampling probabilities for different services and endpoints in order to satisfy certain throughput targets (number of traces per second).

[cmd-jaeger]: https://github.com/jaegertracing/jaeger/tree/main/cmd/jaeger
[jaegerquery-config.go]: https://github.com/jaegertracing/jaeger/blob/main/cmd/jaeger/internal/extension/jaegerquery/config.go
[clockskew.go]: https://github.com/jaegertracing/jaeger/blob/main/cmd/jaeger/internal/extension/jaegerquery/internal/adjuster/clockskew.go
[reverse-proxy]: https://github.com/jaegertracing/jaeger/tree/main/examples/reverse-proxy
[adr-009-ui-base-path-auto-detection.md]: https://github.com/jaegertracing/jaeger/blob/main/docs/adr/009-ui-base-path-auto-detection.md
[storageexporter-readme]: https://github.com/jaegertracing/jaeger/blob/main/cmd/jaeger/internal/exporters/storageexporter/README.md

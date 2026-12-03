---
title: Elasticsearch
aliases: [../elasticsearch]
hasparent: true
---

## Introduction

* Supported ES versions: 7.x, 8.x, 9.x

Elasticsearch version is automatically retrieved from root/ping endpoint. Based on this version Jaeger uses compatible index mappings and Elasticsearch REST API. The version can be explicitly provided via `version:` config property.

A basic Jaeger deployment with Elasticsearch requires no additional initialization beyond [installing and running Elasticsearch](https://www.elastic.co/downloads/elasticsearch). Once it is running, pass the correct configuration values to Jaeger. Alias-based rollover strategies require one-time initialization, as described below.

Elasticsearch also has the following officially supported resources available from the community and Elastic:
- [Docker container](https://hub.docker.com/_/elasticsearch) from Elastic for getting a single node up quickly
- [Helm chart](https://artifacthub.io/packages/helm/elastic/elasticsearch) from Elastic
- [Kubernetes Operator](https://github.com/openshift/elasticsearch-operator) from RedHat

## Configuration

A sample configuration for Jaeger with Elasticsearch backend is available in the Jaeger repository: [config-elasticsearch.yaml]. In the future the configuration documentation will be auto-generated from the schema. Meanwhile, please refer to [config.go][elasticsearch-config.go] as the authoritative source.

### Shards and Replicas

Shards and replicas are some configuration values to take special attention to, because this is decided upon
index creation. [This article](https://www.elastic.co/blog/how-many-shards-should-i-have-in-my-elasticsearch-cluster) goes into
more information about choosing how many shards should be chosen for optimization.

## Write Modes

Jaeger writes spans to Elasticsearch with the `_bulk` API in one of two modes, selected by the `write_mode` property of the storage backend:

```yaml
elasticsearch:
  write_mode: async           # async (default) | sync
  poison_pill_handling: fail  # fail (default) | drop; only used in sync mode
  bulk_processing:
    max_bytes: 5000000        # per-request cap in both modes
    flush_interval: 200ms     # async mode only
    workers: 1                # async mode only
```

| | `async` (default) | `sync` |
|---|---|---|
| How a batch is written | Spans are appended to a client-side buffer that a background worker flushes to `_bulk` | Each batch the pipeline hands to the storage becomes one blocking `_bulk` request |
| What the pipeline learns | The write returns before the data is durable. A failed flush is logged and counted, but the pipeline has already moved on | The write returns only after Elasticsearch acknowledged the request, and returns an error if any span was not persisted |
| Trade-off | Highest throughput and lowest request latency, at the cost of write failures that nobody upstream ever hears about | A write failure is returned to the pipeline, at the cost of one `_bulk` round trip of latency per batch. Whether it reaches the sender depends on the pipeline, see [Data Durability](../../deployment/delivery-guarantees/) |
| `bulk_processing` settings | All apply | Only `max_bytes` applies. A batch larger than it is split into several `_bulk` requests |

Async mode is the default because it costs the least, not because it is the safer choice. Its weakness is that a write failure is invisible upstream: the sender has already been told the spans were accepted, so it has no reason to retry them and no signal to slow down. Sync mode returns the failure to the pipeline instead. What the pipeline has to do with it, for direct OTLP ingest and for the Kafka ingester alike, is described on the [Data Durability](../../deployment/delivery-guarantees/) page.

### Idempotent writes

Every span document has a deterministic `_id` derived from the content of the span, in both write modes. Writing the same span again overwrites the existing document instead of creating a duplicate, so a batch that is retried after a lost acknowledgement leaves exactly one copy of each span. Elasticsearch enforces `_id` uniqueness within one index, so a retry that lands after an alias rollover writes a second copy into the new index. A span whose document cannot be JSON-encoded, for example an attribute holding NaN, is logged and skipped rather than written or reported. Client-supplied ids disable the auto-id fast path in Elasticsearch, which adds a small per-document indexing cost.

### Durability versus searchability

A successful `_bulk` response means the documents are durable, not that they are searchable yet. This holds under the default `index.translog.durability: request`; an index set to `durability: async` acknowledges before the translog is synced to disk, and a backend crash can then lose acknowledged documents. Search visibility is governed by the refresh interval of the index, one second by default, and Jaeger does not ask Elasticsearch to refresh on write because forced refreshes reduce indexing throughput without improving durability. In sync mode a span is therefore acknowledged up to one refresh interval before it appears in search results.

### Poison pills

A poison pill is a document that Elasticsearch rejects on every attempt, for example a span whose attribute conflicts with the type in the index mapping. The synchronous writer reads the per-item status in every `_bulk` response and separates transient failures, such as `429` back-pressure or an unavailable node, from terminal rejections that would fail identically on a retry. A transient failure makes the whole batch return an error so the pipeline retries it. What happens to a terminal rejection is chosen with `poison_pill_handling`:

| Value | Behavior | Use when |
|---|---|---|
| `fail` (default) | The batch returns an error, so the pipeline retries it and the rejected span blocks everything behind it until the document or the mapping is fixed | No span may ever be lost and someone watches the pipeline |
| `drop` | The rejected documents are discarded and logged, and the batch completes | Losing a rare malformed span is acceptable and the pipeline must never stall |

A third disposition, forwarding the rejected spans to a dead-letter pipeline instead of dropping them, is selected by the pipeline topology rather than by this property. The storage stays in `fail` mode and `jaeger_storage_exporter` is declared under `connectors:` instead of `exporters:`, which gives it an output pipeline for the rejected spans; see [Dead-letter pipeline for rejected spans](../../deployment/delivery-guarantees/#dead-letter-pipeline-for-rejected-spans).

Both dispositions act on documents Elasticsearch rejects individually inside an otherwise successful `_bulk` response. A document that makes the whole request fail, such as one larger than `http.max_content_length` (HTTP 413), is retried like any other request failure until an operator removes it or raises the limit.

In async mode this setting has no effect: a rejected document is logged by the bulk buffer and not retried.

## Index Management Strategies

Jaeger supports three index management strategies, configured independently per index type (`spans`, `services`, `dependencies`, and `sampling`; see [config_rotation.go][elasticsearch-config-rotation.go]):

| | **Time-based indices** (`periodic`, default) | **Manual rollover** (`manual_rollover`) | **Automated ILM/ISM rollover** (`auto_rollover`, recommended) |
|---|---|---|---|
| How indices are created | Jaeger creates daily or hourly indices (e.g., `jaeger-span-2024-06-18`) | Operator runs `jaeger-es-rollover init` to create templates, seed indices (e.g., `jaeger-span-000001`), and aliases; a scheduled job creates subsequent indices | Operator runs `jaeger-es-rollover init` to create templates, seed indices, and aliases; Elasticsearch ILM or OpenSearch ISM creates subsequent indices |
| Rollover trigger | Automatic (new time period) | `jaeger-es-rollover rollover` CronJob | Elasticsearch ILM or OpenSearch ISM policy |
| Rollover criteria | Time-based only (`day` or `hour`) | `max_age`, `max_size`, `max_docs` | Elasticsearch ILM: `max_age`, `max_size`, `max_docs`; OpenSearch ISM: `min_index_age`, `min_size`, `min_doc_count` |
| Retention cleanup | `jaeger-es-index-cleaner` CronJob | `jaeger-es-rollover lookback` (optional) + `jaeger-es-index-cleaner` (`ROLLOVER=true`) CronJobs | ILM/ISM policy (when it includes a delete phase or deletion state) |
| External tooling required | None for index creation or rollover | `jaeger-es-rollover init` (one-time) + scheduled rollover/cleanup jobs | `jaeger-es-rollover init` (one-time) + lifecycle policy |
| Trade-offs | Simplest setup; no initialization or rollover CronJob. However, index sizes and shard utilization can vary with traffic, and retention cleanup must be configured separately. | Tried and tested, with time, size, and document-count rollover criteria. Requires one-time initialization and scheduled rollover/cleanup jobs that need ongoing maintenance. | Elasticsearch ILM or OpenSearch ISM manages rollover and retention through lifecycle policies. Requires policy configuration and initial index/alias setup, but eliminates recurring maintenance jobs when the policy handles both operations. |

{{< warning >}}
Choose one index management strategy for each index type. When ILM/ISM manages both rollover and retention for an index type, do not schedule `jaeger-es-rollover rollover` or `jaeger-es-rollover lookback` jobs for those indices, and do not run `jaeger-es-index-cleaner -e ROLLOVER=true` when any matching numbered indices are managed by ILM/ISM or use custom write aliases (the cleaner scans all index types and cannot exclude individual types or identify lifecycle-managed indices). The one-time initialization required to prepare the indices and aliases must still be performed.
{{< /warning >}}

Lifecycle retention is automatic only when the ILM/ISM policy includes a `delete` phase (Elasticsearch ILM) or deletion state (OpenSearch ISM); a policy containing only a rollover action does not automatically delete old indices.

The relevant configuration options are:

| Config property | Default | Relevant strategy | Description |
|---|---|---|---|
| `indices.<type>.rotation.periodic.date_layout` | `2006-01-02` | Time-based (`periodic`) | Daily (`2006-01-02`) or hourly (`2006-01-02-15`) index naming and rotation |
| `indices.<type>.rotation.periodic.rollover_frequency` | `day` | Time-based (`periodic`) | Read-side index scan frequency (`day` or `hour`); does not affect index rotation and must be at least as frequent as `date_layout` |
| `indices.<type>.rotation.manual_rollover.read_alias` | `<prefix><index-name>-read` (e.g., `jaeger-span-read`) | Manual rollover | Optional custom read alias |
| `indices.<type>.rotation.manual_rollover.write_alias` | `<prefix><index-name>-write` (e.g., `jaeger-span-write`) | Manual rollover | Optional custom write alias |
| `indices.<type>.rotation.auto_rollover.read_alias` | `<prefix><index-name>-read` (e.g., `jaeger-span-read`) | Automated ILM/ISM | Optional custom read alias |
| `indices.<type>.rotation.auto_rollover.write_alias` | `<prefix><index-name>-write` (e.g., `jaeger-span-write`) | Automated ILM/ISM | Optional custom write alias |
| `indices.<type>.rotation.auto_rollover.policy_name` | `""` | Automated ILM/ISM | Lifecycle policy name for automated rollover (embedded as `index.lifecycle.name` on Elasticsearch; OpenSearch attaches policies via `ism_template`) |
| `create_mappings` | `true` | All (top-level under `elasticsearch`) | Controls whether Jaeger creates index templates at startup |

In `periodic` mode, `date_layout` controls when Jaeger writes to a new daily or hourly index, whereas `rollover_frequency` controls how Jaeger scans indices during read queries and does not trigger rollover. Choose a read scan frequency that is at least as frequent as the index naming granularity. Daily indices can use `day` or `hour`, while hourly indices require `hour`. A more frequent read scan is allowed. Startup validation rejects configurations where `date_layout` changes more often than `rollover_frequency`.

For daily indices:

```yaml
elasticsearch:
  indices:
    spans:
      rotation:
        periodic:
          date_layout: "2006-01-02"
          rollover_frequency: "day"
```

For hourly indices:

```yaml
elasticsearch:
  indices:
    spans:
      rotation:
        periodic:
          date_layout: "2006-01-02-15"
          rollover_frequency: "hour"
```

The legacy alias and ILM flags (`use_aliases`, `use_ilm`, `span_read_alias`, `span_write_alias`, `service_read_alias`, and `service_write_alias`) have been removed from the configuration and are no longer accepted. Use `indices.<type>.rotation` instead. The `jaeger.es.config.rejectLegacyRotationFlags` feature gate remains registered as Stable for compatibility.

Separately, the per-index fields `indices.<type>.date_layout` and `indices.<type>.rollover_frequency` are deprecated and superseded by `indices.<type>.rotation.periodic`; they cannot be combined with `rotation` on the same index type.

{{< info >}}
`create_mappings` is a global `elasticsearch` configuration option (sibling of `indices`), not a property under each index's `rotation` block. Set it to `false` when templates are managed externally, such as through `jaeger-es-rollover init` or your own automation.

Alias-based rollover requires three separate initialization operations:
1. Creating index templates
2. Creating the initial numbered seed index (e.g., `jaeger-span-000001`)
3. Creating read and write aliases

Jaeger startup with `create_mappings: true` can create index templates for `spans`, `services`, and `sampling` (when adaptive sampling is enabled), deriving the lifecycle policy setting from `indices.spans.rotation.auto_rollover.policy_name` rather than independently resolving a policy for each index type and skipping `dependencies`, but it never creates the initial numbered index or write alias. Setting `create_mappings: true` alone therefore does not complete `manual_rollover` or `auto_rollover` setup; use `jaeger-es-rollover init` (with `create_mappings: false`) or external tooling to prepare all three prerequisites.
{{< /info >}}

## Index Rollover

[Elasticsearch rollover](https://www.elastic.co/guide/en/elasticsearch/reference/master/indices-rollover-index.html) is an index management strategy that optimizes use of resources allocated to indices.
For example, indices that do not contain any data still allocate shards, and conversely, a single index might contain significantly more data than the others.
Jaeger by default stores data in daily indices (`periodic` rotation), which can lead to uneven index sizes and shard utilization. Alias-based rollover can be enabled per index type by configuring `indices.<type>.rotation.manual_rollover` (or `auto_rollover` for ILM/ISM).

Rollover lets you configure when to roll over to a new index based on one or more of the following criteria:

* `max_age` - the maximum age of the index. It uses [time units](https://www.elastic.co/guide/en/elasticsearch/reference/master/common-options.html#time-units): `d`, `h`, `m`.
* `max_docs` - the maximum documents in the index.
* `max_size` - the maximum estimated size of primary shards (since Elasticsearch 6.x). It uses [byte size units](https://www.elastic.co/guide/en/elasticsearch/reference/master/common-options.html#byte-units) `tb`, `gb`, `mb`.

For OpenSearch ISM policies, the corresponding rollover conditions use different names: `min_index_age`, `min_doc_count`, and `min_size`. Refer to the [OpenSearch ISM documentation](https://docs.opensearch.org/latest/im-plugin/ism/policies-operations/) for supported policy conditions.

Manual rollover is more complex than using the default time-based indices. It requires a one-time initialization job to prepare the storage, followed by scheduled jobs to manage rollover and retention.

To learn more about rollover index management in Jaeger refer to this
[article](https://medium.com/jaegertracing/using-elasticsearch-rollover-to-manage-indices-8b3d0c77915d).

For automated rollover using Elasticsearch ILM or OpenSearch ISM, see the [ILM Support](#ilm-support) section.

{{< info >}}
The examples for `jaeger-es-rollover` and `jaeger-es-index-cleaner` tools below are shown using
Docker invocations, but they are also available as standalone binaries on the
[Jaeger GitHub releases page](https://github.com/jaegertracing/jaeger/releases).
{{< /info >}}

### Initialize

The following command prepares templates, initial numbered seed indices, and read/write aliases for rollover deployment:

```sh
docker run -it --rm --net=host \
  jaegertracing/jaeger-es-rollover:latest \
  init http://localhost:9200 # <1>
```

<1> Running with `-e ARCHIVE=true` switches initialization exclusively to archive span storage (`jaeger-span-archive`) instead of `spans`, `services`, `dependencies`, and `sampling`; run a separate invocation without `-e ARCHIVE=true` for main indices. Use `--skip-dependencies` to exclude `jaeger-dependencies`, or `--adaptive-sampling` to include `jaeger-sampling`.

The initializer performs the following three steps for `spans` and `services` (plus `dependencies` unless excluded with `--skip-dependencies`, and `sampling` when `--adaptive-sampling` is set):

1. **Creates index templates** that define field mappings, shard/replica settings, and index patterns (e.g., `jaeger-span-*`). All future rollover indices inherit their schema from these templates.
2. **Creates the first rollover index** (e.g., `jaeger-span-000001`). Subsequent rollovers increment this number.
3. **Creates read and write aliases** (e.g., `jaeger-span-read` and `jaeger-span-write`) pointing to the initial index. Jaeger queries via the read alias and writes via the write alias.

After initialization, deploy Jaeger with `create_mappings: false` and `manual_rollover` configured per index type (omit `read_alias` and `write_alias` to use the default names created by `jaeger-es-rollover`, such as `jaeger-span-read`, `jaeger-span-write`, `jaeger-service-read`, and `jaeger-service-write`; custom alias names require external index, alias, template, and rollover management rather than `jaeger-es-rollover`):

```yaml
elasticsearch:
  create_mappings: false
  indices:
    spans:
      rotation:
        manual_rollover: {}
    services:
      rotation:
        manual_rollover: {}
    dependencies:
      rotation:
        manual_rollover: {}
```

{{< warning >}}
The `jaeger-es-rollover` utility initializes and manages spans and services together. It does not provide an option to exclude either index type individually.

When spans and services use different rollover strategies, do not use the utility's `rollover` or `lookback` commands. Use separate tooling that targets only the intended indices.

The utility also includes dependencies by default (unless `--skip-dependencies` is specified), and sampling when `--adaptive-sampling` is specified.
{{< /warning >}}

### Roll over

The next step is to periodically execute the rollover API which rolls the write alias to a new index based on supplied conditions. The command also adds a new index to the read alias to make new data available for search.

```shell
docker run -it --rm --net=host \
  -e CONDITIONS='{"max_age": "2d"}' \
  jaegertracing/jaeger-es-rollover:latest \
  rollover http://localhost:9200 # <1>
```

<1> The command rolls the alias over to a new index if the age of the current write index is older than 2 days. For more conditions see [Elasticsearch docs](https://www.elastic.co/guide/en/elasticsearch/reference/master/indices-rollover-index.html).

The next step is to remove old indices from read aliases. It means that old data will not be available for search. This provides a similar retention boundary to `max_span_age` in periodic deployments, but works by removing older indices from the read alias rather than filtering queries by age. This step could be optional and old indices could be simply removed by index cleaner in the next step.

```sh
docker run -it --rm --net=host \
  -e UNIT=days -e UNIT_COUNT=7 \
  jaegertracing/jaeger-es-rollover:latest \
  lookback http://localhost:9200 # <1>
```

<1> Removes indices older than 7 days from read alias.

### Remove old data

Historical rollover indices can be removed with `jaeger-es-index-cleaner` using `-e ROLLOVER=true`. This mode scans numbered indices across spans, services, dependencies, and sampling. It skips indices associated with Jaeger's default write aliases, but does not recognize custom write aliases or distinguish ILM/ISM-managed indices.

Do not use this mode when any matching index type is managed by ILM/ISM or uses custom write aliases. Use appropriately scoped external cleanup instead.

```shell
docker run -it --rm --net=host \
  -e ROLLOVER=true \
  jaegertracing/jaeger-es-index-cleaner:latest \
  14 http://localhost:9200 # <1>
```

<1> Remove indices older than 14 days.


## ILM support

[Elasticsearch ILM](https://www.elastic.co/guide/en/elasticsearch/reference/current/index-lifecycle-management.html) (and OpenSearch ISM, Index State Management) automatically manage indices according to performance, resiliency, and retention requirements.

Automated lifecycle management is an alternative to the manual `rollover` + `lookback` + `index-cleaner` workflow described above. When enabled with a policy that includes both rollover and deletion phases/states, Elasticsearch or OpenSearch manages rollover and retention automatically:

* Roll over to a new index by size (bytes or number of documents) or age, retaining previous indices until they are deleted or archived by separate lifecycle actions.
* Delete stale indices to enforce data retention standards (requires a `delete` phase in Elasticsearch ILM or a deletion state in OpenSearch ISM)

To enable automated ILM/ISM rollover:

* Create a lifecycle policy named `jaeger-ilm-policy` (Elasticsearch ILM via `_ilm/policy/jaeger-ilm-policy`, or OpenSearch ISM via `_plugins/_ism/policies/jaeger-ilm-policy` with an `ism_template` matching your Jaeger index patterns).

  For example, the following Elasticsearch ILM policy triggers rollover when the active index is
  older than 1m and sets a `delete` phase `min_age` of 2m measured from rollover rather than
  index creation (ILM polling can also delay both rollover and deletion).

  ```shell
  curl -X PUT \
  http://localhost:9200/_ilm/policy/jaeger-ilm-policy \
  -H 'Content-Type: application/json; charset=utf-8' \
  --data-binary @- << EOF
  {
    "policy": {
      "phases": {
        "hot": {
          "min_age": "0ms",
          "actions": {
            "rollover": {
              "max_age": "1m"
            },
            "set_priority": {
              "priority": 100
            }
          }
        },
        "delete": {
          "min_age": "2m",
          "actions": {
            "delete": {}
          }
        }
      }
    }
  }
  EOF
  ```

* Run the rollover initializer with `ES_USE_ILM=true` (also supports OpenSearch ISM when running against an OpenSearch cluster; set `-e ES_ILM_POLICY_NAME=<name>` if using a policy name other than `jaeger-ilm-policy`):

  ```shell
  docker run -it --rm --net=host \
    -e ES_USE_ILM=true \
    jaegertracing/jaeger-es-rollover:latest \
    init http://localhost:9200 # <1>
  ```

  <1> Running a separate invocation with `-e ARCHIVE=true` initializes archive span storage (`jaeger-span-archive`) only, instead of `spans`, `services`, `dependencies`, and `sampling`; omit it when initializing main indices.

  {{< info >}}
  Make sure the configured ILM/ISM policy (`jaeger-ilm-policy` by default) exists before running `init`; otherwise, initialization fails.
  {{< /info >}}

  {{< warning >}}
  When mixing strategies across index types (for example, `periodic` for spans and `auto_rollover` for services), do not run `jaeger-es-rollover -e ES_USE_ILM=true init`. The initializer installs lifecycle settings in both spans and services templates whose index patterns (such as `jaeger-span-*`) match periodic span indices as well. Use external tooling to initialize and apply lifecycle templates only to the intended index types. For OpenSearch, also restrict the ISM policy's `ism_template.index_patterns` to the intended index types so the policy does not attach to periodic span indices.
  {{< /warning >}}

  The initializer performs the three operations [described above](#initialize) (creates index templates, initial numbered seed indices, and read/write aliases), with these lifecycle additions:

  * Validates that the configured ILM or ISM policy (default: `jaeger-ilm-policy`) exists in the cluster.
  * Embeds `index.lifecycle.name` and `index.lifecycle.rollover_alias` in templates on Elasticsearch, or `plugins.index_state_management.rollover_alias` (set to the write alias; OpenSearch attaches the policy through its `ism_template`) in templates on OpenSearch.
  * Sets `is_write_index: true` on the write aliases so Elasticsearch or OpenSearch can perform automatic rollovers.

  When the policy manages both rollover and deletion for an index type, do not schedule the `rollover`, `lookback`, or rollover `index-cleaner` cron jobs for those indices.

  After initialization, deploy Jaeger with `create_mappings: false` and `auto_rollover` configured per index type:

  ```yaml
  elasticsearch:
    create_mappings: false
    indices:
      spans:
        rotation:
          auto_rollover:
            policy_name: "jaeger-ilm-policy"
      services:
        rotation:
          auto_rollover:
            policy_name: "jaeger-ilm-policy"
      dependencies:
        rotation:
          auto_rollover:
            policy_name: "jaeger-ilm-policy"
  ```

  `auto_rollover.policy_name` describes the lifecycle policy used for automated rollover. When Jaeger creates templates (`create_mappings: true`), template integration differs by backend: Elasticsearch embeds `index.lifecycle.name` from `indices.spans.rotation.auto_rollover.policy_name`, whereas OpenSearch attaches the policy via its own `ism_template` (though `indices.spans.rotation.auto_rollover.policy_name` must still be non-empty for Jaeger to enable `plugins.index_state_management.rollover_alias` in startup templates).


## Upgrading

Elasticsearch defines wire and index compatibility versions. The index compatibility defines
the minimal version a node can read data from. For example Elasticsearch 8 can read indices
created by Elasticsearch 7, however it cannot read indices created by Elasticsearch 6 even
though they use the same index mappings. Therefore upgrade from Elasticsearch 7 to 8 does not require any
data migration. However, upgrade from Elasticsearch 6 to 8 has to be done through Elasticsearch 7 and wait
until indices created by ES 6.x are removed or explicitly reindexed.

Refer to the Elasticsearch [documentation](https://www.elastic.co/docs/deploy-manage/upgrade/deployment-or-cluster)
for wire and index compatibility versions. Generally this information can be retrieved from root/ping REST endpoint.

### Reindex

Manual reindexing can be used when upgrading from Elasticsearch 6 to 8 (through Elasticsearch 7)
without waiting until indices created by Elasticsearch 6 are removed.

1. Reindex all span indices to new indices with suffix `-1`:

```bash
curl -ivX POST -H "Content-Type: application/json" \
  http://localhost:9200/_reindex -d @reindex.json
{
  "source": {
    "index": "jaeger-span-*"
  },
  "dest": {
    "index": "jaeger-span"
  },
  "script": {
    "lang": "painless",
    "source": "ctx._index = 'jaeger-span-' + (ctx._index.substring('jaeger-span-'.length(), ctx._index.length())) + '-1'"
  }
}
```

2. Delete indices with old mapping:

    ```bash
    curl -ivX DELETE -H "Content-Type: application/json" \
      http://localhost:9200/jaeger-span-\*,-\*-1
    ```

3. Create indices without `-1` suffix:

    ```bash
    curl -ivX POST -H "Content-Type: application/json" \
      http://localhost:9200/_reindex -d @reindex.json
    {
      "source": {
        "index": "jaeger-span-*"
      },
      "dest": {
        "index": "jaeger-span"
      },
      "script": {
        "lang": "painless",
        "source": "ctx._index = 'jaeger-span-' + (ctx._index.substring('jaeger-span-'.length(), ctx._index.length() - 2))"
      }
    }
    ```

4. Remove suffixed indices:

    ```bash
    curl -ivX DELETE -H "Content-Type: application/json" \
      http://localhost:9200/jaeger-span-\*-1
    ```

Run the commands analogically for other Jaeger indices.

There might exist more effective migration procedure. Please share with the community any findings.

[config-elasticsearch.yaml]: https://github.com/jaegertracing/jaeger/blob/main/cmd/jaeger/config-elasticsearch.yaml
[elasticsearch-config.go]: https://github.com/jaegertracing/jaeger/blob/main/internal/storage/elasticsearch/config/config.go
[elasticsearch-config-rotation.go]: https://github.com/jaegertracing/jaeger/blob/main/internal/storage/elasticsearch/config/config_rotation.go

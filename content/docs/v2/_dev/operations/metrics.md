---
title: Metrics Reference
linkTitle: Metrics
description: Metrics that Jaeger emits about itself
hasparent: true
---

This page lists the metrics that Jaeger reports about itself on its `/metrics` endpoint. See [Monitoring Jaeger](../monitoring/) for how to collect them and which ones to watch.

The list is generated from Jaeger's integration tests. A running instance reports only the metrics of the components that it uses, so some of these may be missing from yours.

{{< metrics >}}

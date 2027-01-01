# Release instructions

Each Jaeger version is documented in a separate directory e.g. [content/docs/v2/2.13/](./content/docs/v2/2.13/). A special directory [content/docs/v2/_dev/](./content/docs/v2/_dev/) is reserved for the changes to be published as the next version. If you are adding documentation for features that are not yet released in the main Jaeger repository, add your changes to the `_dev_` directory. If you're adding documentation for already released features, you may need to make the same change twice, i.e. in the most recent release (e.g. `2.14/`) and in the `_dev/` directories.

<!-- BEGIN_CHECKLIST -->
Before creating a new release:

  - Make sure all outstanding PRs for that version are merged to `next-release` directory.
  - Make sure the actual Jaeger release is done and Docker images for the new version are published.

To create a new release:
  - Run `scripts/pre-release.sh <version>` with the v2 version number (same version as in the main Jaeger repo). It checks that every link from `_dev` into the `jaeger` and `jaeger-ui` repositories still resolves at the release tag; if any file moved, fix the links in `_dev` with a normal pull request and run the script again. When all links resolve, it offers to trigger the [Release](https://github.com/jaegertracing/documentation/actions/workflows/ci-release.yml) workflow, which can also be triggered manually on GitHub with the same version number. The workflow creates a [pull request](https://github.com/jaegertracing/documentation/pulls) with the documentation changes. The workflow is using a bot token which [expires every year](https://github.com/jaegertracing/documentation/issues/1037).
  - Run the workflow within 7 days of the Jaeger release. It builds the [metrics reference](./content/docs/v2/_dev/operations/metrics.md) from the `metrics_snapshot_*` artifacts of Jaeger's CI, which expire after that. If they are gone, the workflow logs a warning and the page is published without the list.
  - Approve and merge that pull request. The site will be rebuilt automatically.
  - Verify that [jaegertracing.io](https://www.jaegertracing.io/docs/latest) redirects to the new documentation release version URL.

<!-- END_CHECKLIST -->

### Note on v1 releases

The Jaeger project has stopped producing artifacts for v1, so the documentation release process now only handles v2 versions. The CLI documentation generation (which was only applicable to v1) has been removed from the automated release process.


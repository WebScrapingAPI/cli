# Releasing wsa-cli

## Publish a version

1. Merge contributions into `main`. Review the changes to the CLI, bundled skills, dependencies and workflows.
2. As `suciudan`, open a pull request from this repository into [production](https://github.com/WebScrapingAPI/cli/compare/production...main). Use `main` for routine releases.
3. Wait for the Node 20 and 24 checks. Merge the PR yourself. Opening a PR, closing it without merging, or pushing a branch does not publish.
4. Check [Release CLI](https://github.com/WebScrapingAPI/cli/actions/workflows/release.yml), the npm version and the GitHub release.

GitHub starts the workflow on the protected production branch so its deployment uses the production ref. Before publishing, the workflow looks up the exact commit’s merged PR and verifies the author, merge actor, rerun actor and source repository. Use GitHub account ID `1799877` and repository ID `1492860901`. Production branch protection requires a PR, limits updates to `suciudan`, applies to admins and requires both Node checks. The `production` environment accepts only the `production` branch. Administrators can change repository policy. Keep npm ownership restricted to the designated owner.

The verification job runs without npm publishing privileges. It checks production OAuth routing, tests the packed CLI offline and supplies the artifact ID and SHA-512 digest to the release job. The release job verifies the digest, publishes that tarball to npm using OIDC with provenance and tags the merge commit. No npm access token belongs in GitHub.

## Initial npm configuration

Use Node.js 24 with a current npm CLI. Run these checks from a clean checkout before registering the package.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run test:package -- "$PWD"
node scripts/check-production.js
```

Test `node bin/wsa-cli.js login --no-browser` with an existing production account and an isolated profile. Verify `status` and `tools`. Revoke the temporary token with `logout`. Never use live signups as a release check.

Sign in to npm with the sole owner account. To reserve a new name before the first GitHub release, use a separate prerelease in an isolated folder. Keep the stable version available for the production PR.

```sh
npm whoami
reserve=$(mktemp -d)
tar -xzf ./wsa-cli-0.1.0.tgz --strip-components=1 -C "$reserve"
(
  cd "$reserve"
  npm pkg set version=0.1.0-rc.0
  npm stage publish --access public --ignore-scripts --tag next
)
npm owner ls wsa-cli
npm trust github wsa-cli --repo WebScrapingAPI/cli --file release.yml --env production --allow-publish
npm trust list wsa-cli
```

Keep the prerelease unpublished. Removing the last stage before a stable release can remove the package placeholder and its trust settings, triggering a [24-hour publishing delay](https://docs.npmjs.com/policies/unpublish/). Confirm ownership and [trusted publishing](https://docs.npmjs.com/trusted-publishers/) with two-factor authentication. Merge the production PR within two days so the first automated publish validates the connection. Verify the public release before discarding the reservation.

## Versioning and recovery

The first release uses the manifest version. Later merges increment the latest stable patch tag in the merged history. To select a higher version, raise the manifest and lockfile version in the PR. The workflow changes the version only in its checkout.

After an interrupted release, rerun **all jobs** for that merge from the owner account. If npm already serves an identical tarball, the workflow finishes the GitHub release without publishing again. A conflicting digest stops the release. Resolve it before another merge. Never move a published tag.

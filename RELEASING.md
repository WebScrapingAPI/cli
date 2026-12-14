# Releasing webscrapingapi-cli

## Publish a version

1. Merge contributions into `main`. Review the changes to the CLI, bundled skills, dependencies and workflows.
2. As `suciudan`, open a pull request from this repository into [production](https://github.com/WebScrapingAPI/cli/compare/production...main). Use `main` for routine releases.
3. Wait for the Node 20 and 24 checks. Merge the PR yourself. Opening a PR, closing it without merging, or pushing a branch does not publish.
4. Check [Release CLI](https://github.com/WebScrapingAPI/cli/actions/workflows/release.yml), the npm version and the GitHub release.

The release workflow verifies the author, merge actor, rerun actor and source repository. Use GitHub account ID `1799877` and repository ID `1492860901`. Production branch protection requires a PR, limits updates to `suciudan`, applies to admins and requires both Node checks. The `production` environment accepts only the `production` branch. Administrators can change repository policy. Keep npm ownership restricted to the designated owner.

The verification job runs without npm publishing privileges. It checks production OAuth routing, tests the packed CLI offline and supplies the artifact ID and SHA-512 digest to the release job. The release job verifies the digest, publishes that tarball to npm using OIDC with provenance and tags the merge commit. No npm access token belongs in GitHub.

## Initial npm configuration

Use Node.js 24 with a current npm CLI. Run these checks from a clean checkout before registering the package.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run test:package -- "$PWD"
node scripts/check-production.js
```

Test `node bin/webscrapingapi-cli.js login --no-browser` with an existing production account and an isolated profile. Verify `status` and `tools`. Revoke the temporary token with `logout`. Never use live signups as a release check.

Sign in to npm with the sole owner account. For a new name, use the tested tarball for the first publication. Verify ownership and configure [trusted publishing](https://docs.npmjs.com/trusted-publishers/) for the exact workflow and environment.

```sh
npm whoami
npm publish ./webscrapingapi-cli-0.1.0.tgz --access public --ignore-scripts
npm owner ls webscrapingapi-cli
npm trust github webscrapingapi-cli --repo WebScrapingAPI/cli --file release.yml --env production --allow-publish
npm trust list webscrapingapi-cli
```

Use npm's two-factor authentication. Configure trusted publishing close to the first automated publish. A new connection expires if unused for two days. The initial production merge can verify an identical manually published version and create its GitHub release. This does not exercise the OIDC connection.

## Versioning and recovery

The first release uses the manifest version. Later merges increment the latest stable patch tag in the merged history. To select a higher version, raise the manifest and lockfile version in the PR. The workflow changes the version only in its checkout.

After an interrupted release, rerun **all jobs** for that merge from the owner account. If npm already serves an identical tarball, the workflow finishes the GitHub release without publishing again. A conflicting digest stops the release. Resolve it before another merge. Never move a published tag.

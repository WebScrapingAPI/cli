# Releasing webscrapingapi-cli

Open a pull request from `main` to `production` in this repository. Review the diff, including the bundled skills and workflows. Merging the PR starts [Release CLI](.github/workflows/release.yml). Closing it without merging or pushing directly to the branch does not publish. Route fork contributions through `main` first so the release job has write access.

The workflow tests the merged commit, checks the production OAuth routes, installs the npm tarball offline and runs its executable. It publishes that tarball with provenance, then creates the matching GitHub tag and release with generated notes. Releases run one at a time.

## First release

1. Use a clean Linux checkout with Node.js 24. Run `npm test` and `npm run test:package -- "$PWD"` to save a checked tarball. With the npm owner account, run `npm stage publish ./webscrapingapi-cli-0.1.0.tgz --access public` once. For a new name, npm creates a public placeholder and holds the CLI for review.
2. Leave the version unapproved until `node scripts/check-production.js` succeeds and a maintainer completes browser sign-in with `node bin/webscrapingapi-cli.js login`. Confirm with `node bin/webscrapingapi-cli.js status`. Use a separate test profile to keep existing credentials intact.
3. Check `npm stage list webscrapingapi-cli` and review the staged version. Approve the tested tarball on npm before merging the first production PR. If its contents changed, discard the stale stage and review the replacement. A pending stage reserves its version.
4. Merge the production PR. If npm already serves the identical version, the workflow verifies its SHA-512 digest and creates the GitHub release. Different contents stop the release.

## Trusted publishing

The GitHub environment named `production` must only allow deployments from the `production` branch. Set up [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) with the package owner account within two days of the first **automated npm publish**. A manually approved stage does not validate the connection. With a recent npm CLI, run the following command and complete npm's authentication prompt.

```sh
npm trust github webscrapingapi-cli --repo WebScrapingAPI/cli --file release.yml --env production --allow-publish
```

Verify the repository, workflow, environment and direct publish permission with `npm trust list webscrapingapi-cli`. No npm token is needed in GitHub. If the connection expires before use, recreate it in npm package settings.

## Versioning and recovery

The first release uses `package.json` version `0.1.0`. Each subsequent merge increments the patch number from the latest stable `vX.Y.Z` tag in the merged history. To select a higher version, raise `version` in `package.json` in the PR. The workflow changes the version only in its checkout.

If a check fails or an upload is interrupted, fix the underlying issue and rerun the same job. If npm succeeded and GitHub failed, the rerun verifies the registry tarball and finishes the GitHub release. Resolve conflicts before merging another release PR. Never move a published tag.

# Working in the Ethereum Classic edition fork

`chippr-robotics/fairwins-classic` is a fork of `chippr-robotics/fairwins-platform`. It houses the
Ethereum Classic edition (spec 128): tenant `classic`, bounded to Ethereum Classic (61) and Mordor (63).

Everything in `CLAUDE.md` and the developer guide still applies, except where this page says
otherwise. The fork is kept as close to the platform as possible, because it keeps taking the
platform's changes and sending its own back.

## Branches

| Branch | What it is | Who writes to it |
| :-- | :-- | :-- |
| `main` | The trunk. Feature pull requests target it. | Merged pull requests only |
| `staging` | A mirror of the platform's `staging`. | Fast-forward from the platform only, never a commit of our own |

Where the platform's guide says "branch from `staging`" and "merge into `staging`", here it is `main`.

## What is claimed in the platform, not here

- **Spec numbers.** `specs/` is one namespace across both repositories. A number is claimed by
  merging a reservation pull request into the **platform's** `staging` (spec 128 was). A number
  taken only here can collide with one the platform takes later.
- **Work.** The shared backlog (`fairwins-backlog` skill) is the claim record for this repository
  too. Issues are off here; discussion that needs an issue goes on the platform's tracker.

## CI

The pipeline is the platform's, unchanged. Two differences:

1. **Jobs that need the platform's own infrastructure skip here.** Each has
   `github.repository == 'chippr-robotics/fairwins-platform'` in its `if:`. They are the jobs that
   tag or draft a release, deploy, apply or plan infrastructure, publish the docs site, and write
   issues or labels. No job that tests, lints, builds or scans the code is guarded.
2. **`edition-build.yml` exists only here.** It builds the `classic` tenant for 61 and 63 and
   proves a build for any other network is refused. Every other job builds the default tenant.

What does not run here as a result:

- The platform's release train does not run: no `v*` release is cut and no `v*` tag is created
  here. The edition has its own release, cut by hand (see Releases below).
- The Android emulator and iOS simulator smoke tests live inside the release workflow, so they do
  not run. `native-build.yml` still compiles both shells on a pull request that touches them.

Repository settings the owner holds (no workflow can set them):

- Dependabot alerts must be on. `dependency-alerts.yml` fails when it cannot read them.
- A ruleset on `main` decides which checks are required. Do not require a path-filtered check.

## Taking the platform's changes

```bash
git remote add platform https://github.com/chippr-robotics/fairwins-platform   # once
git fetch platform staging --tags
git push origin platform/staging:staging      # fast-forward only; never force
git push origin --tags                        # the version gate reads release tags
```

Then open a pull request from `staging` into `main`, with a conventional title (the
`Change classification` check reads it), and merge it with a merge commit.

When the two branches conflict, do not resolve on `staging`. Branch from `main`, merge the
platform's `staging` commit into that branch, resolve there and open the pull request from it.
Where both sides carry the same change, take the platform's text and keep only what this edition
adds, so the next sync has less to resolve.

**A push to `staging` runs the workflow files in the pushed commit.** Sync only from a platform
commit that carries the repository guards. Before that change is in the platform's `staging`,
its `staging-deploy.yml` would tag a release candidate here.

## Sending changes to the platform

A change goes to the platform when it is not specific to this edition: a fix for a defect the
platform also has, a mechanism any tenant can use, a workflow or gate improvement.

1. Branch from the platform's `staging`, not from this repository's `main`.
2. Carry only that change, with its tests.
3. Open the pull request in the platform, under the platform's rules (backlog claim,
   `Backlog: B-NNN` in the body).
4. When it merges, it returns here through the next `staging` sync. If the same change is already
   on `main` here, make it byte-identical, so the sync merges cleanly.

What stays here: `tenants/classic/`, `README.md`, `edition-build.yml`, `edition-release.yml`,
`scripts/edition/`, this page, and anything that would change the default tenant's behaviour in the
platform without the platform asking for it.

`README.md` describes this repository, not the platform. When a sync changes the platform's README,
keep this one and carry over only a fact that is also true here.

## Dependabot

Version updates are off in this fork: every `open-pull-requests-limit` in `.github/dependabot.yml`
is `0`. Dependencies are changed in the platform and arrive through the upstream sync. A
version-update pull request here would target the `staging` mirror, which must stay equal to the
platform's branch, and would run the whole CI for a change that cannot be merged.

Alerts and security updates stay on. They do not use those limits.

When a platform sync changes `.github/dependabot.yml`, keep the limits at `0`.

## Releases

An edition release is cut by hand: Actions ▸ Edition Release ▸ Run workflow on `main`, with a
version. Tags are `classic-vMAJOR.MINOR.PATCH`; `v*` tags belong to the platform and arrive with
each sync. See `specs/128-etc-network-edition/contracts/host-contract.md` for what a release
publishes and what a host does with it.

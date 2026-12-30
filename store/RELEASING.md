# Releasing

Every pull request runs the tests and builds the ZIP (`.github/workflows/ci.yml`).
Merging sends nothing to the store. A release starts only when you run the
**Release** workflow.

## One-time setup

The store API cannot create a new item, so the first version is uploaded by hand.

1. In the [Developer Dashboard](https://chrome.google.com/webstore/devconsole),
   upload the first ZIP, fill in the listing and privacy tabs and publish it.
   The Google account needs 2-step verification.
2. In [Google Cloud Console](https://console.cloud.google.com/), create a project,
   enable **Chrome Web Store API**, create a service account (no roles) and
   download a JSON key for it.
3. In the Developer Dashboard, open **Settings** and add the service account email
   in the service account field.
4. In the GitHub repo, under Settings > Secrets and variables > Actions:
   - secret `CWS_SERVICE_ACCOUNT_KEY`: the whole JSON key file
   - variable `CWS_PUBLISHER_ID`: Dashboard > Publisher > Settings
   - variable `CWS_EXTENSION_ID`: the 32-letter item ID

Never commit the key file.

The **Check store connection** workflow runs every hour, and by hand from the
Actions tab. It only reads from the store. When the published or submitted
status changes (for example approved or rejected), it comments on the
**Chrome Web Store status** issue and mentions the repository owner. GitHub
turns off scheduled workflows after 60 days without repository activity; turn it
back on in the Actions tab.

## Naming rules

- PR title: `type(scope): description`, scope optional. CI checks it.
- Branch: `type/short-description`, for example `fix/popup-save` (`claude/...`
  is also allowed). CI checks it.
- Merge with **Squash and merge**, so the PR title becomes the commit on `main`.

| Type | Version increment |
|------|-------------------|
| `feat` | minor |
| `fix`, `perf` | patch |
| `!` after the type, or a `BREAKING CHANGE:` footer | major |
| `refactor`, `docs`, `test`, `chore`, `ci`, `build`, `style` | none |

## Each release

In GitHub: **Actions** > **Release** > **Run workflow** (branch `main`). It works
out the version from the commits since the last `v*` tag, puts it in the ZIP,
submits it for Google's review, then creates the tag and GitHub release. If
nothing needs a release, it does nothing.

The released version is the Git tag. `version` in `manifest.json` in the
repository is not updated, so do not edit it or push tags by hand.

If the store refuses an upload (for example while the previous version is still
in review), no tag is created. Run the workflow again later.

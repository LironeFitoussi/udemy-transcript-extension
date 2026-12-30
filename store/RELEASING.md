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

To check the connection, run the **Check store connection** workflow in the
Actions tab. It only reads, and shows the published and submitted versions.

## Each release

In GitHub: **Actions** > **Release** > **Run workflow** (branch `main`), pick
`patch`, `minor` or `major`, and run. It raises the version in `manifest.json`,
pushes that commit to `main`, builds the ZIP, submits it for Google's review,
then creates the tag and GitHub release. Do not edit the version or push tags by
hand.

If the run fails after the version commit (for example the store refuses an
upload while the previous version is still in review), fix the cause and run it
again with `none`, which submits the current version without raising it.

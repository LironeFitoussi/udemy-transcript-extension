# Releasing

Every pull request runs the tests and builds the ZIP (`.github/workflows/ci.yml`).
Pushing a tag `vX.Y.Z` runs `release.yml`: tests, ZIP, GitHub release, and, once
configured, upload and submission to the Chrome Web Store.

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

1. Raise `version` in `manifest.json` and merge to `main`.
2. Tag that commit and push the tag:

   ```bash
   git checkout main && git pull
   git tag v1.0.3 && git push origin v1.0.3
   ```

A pushed tag submits the version for Google's review.

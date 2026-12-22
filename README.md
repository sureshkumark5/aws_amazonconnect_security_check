# Amazon Connect security check

A web app and command-line tool that reviews Amazon Connect projects. It reads contact flows, Terraform, Lambda code, chat widget code, logs and text diagrams, then gives a release verdict, the reasons and the fixes.

**Your code stays on your machine.** The web app has no server, and its content security policy blocks requests from the page's code.

**New here? Read the [user guide](docs/USER_GUIDE.md).** To present it, use the [ten-minute demo](docs/DEMO.md).

![The overview of a sample project, with the verdict, the score and a bar for each quality area](docs/images/overview.png)

## Use it

**In a browser:** run it with Node 22 or later:

```sh
npm start        # this PC only, http://localhost:8080
npm run share    # also open to your office network
```

There is nothing to install and it works without internet access (only the font changes). Everyone's files are read in their own browser and are not sent to the PC that runs it. Choose **Scan your project** and pick a repo folder, some files or a .zip.

**On the command line or in a pipeline** (Node 22 or later, nothing to install):

```sh
node cli/scan.mjs ../my-connect-repo --out reports --fail-on critical
```

This writes Markdown, JSON and SARIF reports. It exits with 1 if a finding at or above the chosen level is open. `examples/connect-check.yml` is a ready GitHub Actions job.

## What it checks

110 checks in eight areas: security, fallback and default routing, exception handling, stability, performance, code standards, naming and tags, and current AWS approach. See [docs/RULES.md](docs/RULES.md).

Each check names its basis: AWS documentation, an industry standard, a team standard, a community source or a secondary source. Where AWS pages disagree on a number, the app says so.

## How the score works

- Each check is worth 10 points (critical), 5 (high), 2 (medium) or 1 (low).
- The score is the points passed, divided by the points of all checks that had something to examine.
- A check with nothing to examine is shown as **not assessed**. It is never counted as passed.
- **Not ready:** a critical finding is open. **Ready with conditions:** a high one is open. **Ready:** neither.

## Set your team standards

Open **Standards** in the app, set your naming pattern, tags, member-data words and limits, then export `connect-check.config.json` to the root of your project repo. The app and the command line both read it. Accepted risks are kept there too, each with a reason, an owner and an end date.

If this repo is public, keep that file in your private project repo, not here.

## Limits

- The checks look for known patterns in text. They can miss problems and can raise false alarms.
- It does not connect to AWS, so it sees what is in the code, not what is deployed.
- Pictures (PNG, PDF, Visio) are not read. Use the Architecture review page for those.
- It cannot tell what a Lambda name, a member-data word or a queue means in your business. Tune the standards.
- It does not replace a security review, a penetration test, or legal advice on HIPAA. Run Checkov or a similar scanner as well for full Terraform coverage.

## Change it

| Path | What it holds |
|---|---|
| `engine/rules-flow.js`, `rules-code.js`, `rules-infra.js` | The checks |
| `engine/data.js` | Dated AWS facts: runtimes, releases, end-of-support dates, review questions |
| `engine/parse.js` | Readers for flows, Terraform, logs and code |
| `app/` | The web app |
| `samples/` | A flawed and a fixed project, both made up |

Run `npm test` before you push. After changing samples or rules, run `npm run samples` and `npm run docs`. Review `engine/data.js` each month against the AWS release notes. The current data is from 22 December 2026.

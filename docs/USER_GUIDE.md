# User guide

This guide is for developers who scan their code, leads who set the standards, and whoever runs the app for the team.

- [Start the app](#start-the-app)
- [Collect your files](#collect-your-files)
- [Run a scan](#run-a-scan)
- [Read the result](#read-the-result)
- [Fix a finding](#fix-a-finding)
- [Accept a risk](#accept-a-risk)
- [Use the flow map](#use-the-flow-map)
- [Do the architecture review](#do-the-architecture-review)
- [Check what is new from AWS](#check-what-is-new-from-aws)
- [Set your team standards](#set-your-team-standards)
- [Export and share](#export-and-share)
- [Run it on every pull request](#run-it-on-every-pull-request)
- [Keep it up to date](#keep-it-up-to-date)
- [Solve common problems](#solve-common-problems)

## Start the app

You need Node 22 or later. There is nothing else to install, and the app works without internet access.

1. On the GitHub repo page, choose **Code**, then **Download ZIP**, and unzip it. You can also clone the repo.
2. Open a terminal in that folder.
3. Run one of these:

| Command | Who can open it |
|---|---|
| `npm start` | Only you, at http://localhost:8080 |
| `npm run share` | Your office network. The terminal prints the address to send to your team. |

Press Ctrl+C to stop. To use another port, set `PORT` first: `$env:PORT=9000` in PowerShell, or `PORT=9000 npm start` on Mac and Linux.

`npm run share` uses plain http and has no sign-in, so use it only on a trusted network. The server gives out the app's own files and nothing else from the folder.

**Where do my files go?** Nowhere. Each person's browser reads their own files, and they are not sent to the PC that runs the app.

## Collect your files

Put everything for one project in one folder. Scan it together, because some checks compare a flow with its Lambda and Terraform.

| Part | What to include | How to get it |
|---|---|---|
| Contact flows | `.json`, `.tftpl` or `.tpl` | Export from the flow designer, or use the command below |
| Terraform | `.tf` files, all folders | Your repo |
| Lambda | `.py`, `.js`, `.mjs`, `.ts` and `package.json` | Your repo |
| Chat widget | `.html`, `.js`, `.jsx`, `.tsx`, `.vue`, `.svelte` | Your repo |
| Logs | `.log`, or `.txt`, `.csv` and `.json` from CloudWatch, up to 8 MB each | Use the command below |
| Diagrams | `.mmd`, `.puml`, or `.drawio` saved without compression | Your design tool |

Get one flow with the AWS CLI:

```sh
aws connect describe-contact-flow --instance-id INSTANCE_ID --contact-flow-id FLOW_ID > flows/my-flow.json
```

Get the last hour of a log group:

```sh
aws logs tail LOG_GROUP_NAME --since 1h --format short > logs/my-flow.log
```

Logs can hold member data. Follow your company's rules on where you may save them, and delete them after the scan.

Files in test folders are used only to see whether flow tests exist. Folders such as `node_modules`, `.git`, `.terraform`, `dist` and `build` are skipped.

## Run a scan

![The scan window with a drop area and buttons to choose a folder or files](images/scan.png)

1. Choose **Scan your project**.
2. Drop a folder, files or a .zip on the box, or choose **Choose a folder**. Your browser may ask you to confirm an "upload". It is only the browser's wording for reading a folder.
3. The Overview opens with your result.

For one quick check, open **Paste one file**, enter a file name with the right ending, such as `flow.json` or `main.tf`, and paste the contents.

Your project is kept only while the page is open. Reload the page and you need to scan again. **Yours**, **Sample as built** and **After fixes** at the top switch between your project and the samples.

## Read the result

![The overview with the verdict, the score, a bar for each quality area and the number of findings by severity](images/overview.png)

**The verdict**

| Verdict | Meaning |
|---|---|
| Not ready to release | At least one critical finding is open |
| Ready with conditions | No critical findings, but at least one high finding is open |
| Ready to release | No critical or high findings are open |

**The severity**

| Severity | What to do | Points |
|---|---|---|
| Critical | Fix before release | 10 |
| High | Fix before go-live, or accept with an owner | 5 |
| Medium | Plan it in a coming sprint | 2 |
| Low | Improve when you work on that file | 1 |

**The score** is the points of the checks that passed, divided by the points of all checks that had something to examine. Compare a project with its own earlier score, not with another project that gave different files.

**Not assessed** means that a check found nothing to examine, for example because no logs were given. It does not mean passed. A high score with many checks not assessed tells you little, so look at **What was scanned**.

Select a bar or a number to open those findings.

## Fix a finding

![An open finding with the code, the file and line, and the form to accept the risk](images/finding.png)

1. Open **Findings**. Filter by severity, quality area or project part, or search for a file name.
2. Open a heading. The heading is the standard to meet. Below it you see why it matters, how to fix it, and each place in your code with its line number.
3. Read the **Basis**. It tells you how firm the rule is:

| Basis | Meaning |
|---|---|
| AWS documentation | AWS states it, or states the fact behind it |
| Industry standard | From OWASP, WCAG, Checkov or common practice |
| Team standard | A good practice that you can change to suit your team |
| Community source | Reported by others. Test it in your own instance. |
| Secondary source | Not yet confirmed on an AWS page |

4. Change your code and scan again.

Test examples before you use them. They show the pattern and do not know your setup.

## Accept a risk

Use this when a finding is a false alarm, or when you have decided to live with it for now.

1. In the finding, choose **Accept this risk**.
2. Enter the reason, an owner and an end date. The date starts at 90 days from today.
3. Choose **Accept**. The finding stops counting towards the verdict and the score.
4. Export the standards file and commit it to your project repo. Until you do, the acceptance exists only in your browser.

After the end date, the finding counts again. To undo it earlier, choose **Reopen**. An accepted finding stays accepted if its line moves, but not if you rename the file.

If a check never applies to your team, turn it off on the **Rules** page instead.

## Use the flow map

![The flow map with a block selected and, beside it, what happens to the member when that block fails](images/flow-map.png)

The list beside the map shows each routing block and where the member goes if it fails.

- **Problem:** the contact is dropped, gets stuck, or reaches a transfer with no queue set.
- **Safe:** the member reaches a queue, or is told what to do before the contact ends.

Select a block to draw its failure path in white. Rose blocks have a critical finding, and peach blocks a high one. Dashed lines are error branches.

The map follows one flow at a time. If the contact moves to another flow or module, open that one as well.

## Do the architecture review

Some questions cannot be answered from code, such as whether a Region switch was rehearsed. Go through them with your architects.

Choose **Yes**, **No** or **Not needed**, and add the evidence: a link, a name or a date. The answers are saved in your browser and go into the Markdown and JSON reports. They do not change the score. Let one person keep the answers for each project, and choose **Clear all answers** before you start another.

This is also the place to cover diagrams that are pictures. The app does not read PNG, PDF or Visio files.

## Check what is new from AWS

**Latest from AWS** has three parts:

- **Newer ways to do it:** what each release replaces, marked if the older way is in your project.
- **End of support:** dates for runtimes and services, marked if they are in your project.
- **Where AWS pages disagree:** numbers you should confirm with AWS.

The page shows the date the facts were checked. It does not update itself. See [Keep it up to date](#keep-it-up-to-date).

## Set your team standards

![The standards page with fields for the naming pattern, tags, member-data words and limits](images/standards.png)

Do this once as a team, before the first real scan.

1. Open **Standards**.
2. Set your naming pattern as a regular expression. Use **Try a name** to test it.
3. Set the required tags, the words that mark member data, and the limits.
4. Say whether Global Resiliency is in scope. This turns the two-Region checks on or off.
5. Choose **Export the standards file**, and commit `connect-check.config.json` to the root of your project repo.

When you scan a folder that holds this file, the app uses it in place of the settings in your browser. The command line uses it too.

If this app's repo is public, do not put your standards file in it.

## Export and share

Choose **Export**:

| Choice | Use it for |
|---|---|
| Report for people | Reviews, email and tickets (Markdown) |
| Findings for code scanning | GitHub code scanning and many editors (SARIF) |
| Full results | Your own dashboards (JSON) |
| Standards and accepted risks | Your project repo |
| Copy the report | Pasting into a page or a ticket |

The reports hide common secrets, email addresses, phone numbers and Social Security numbers. They cannot find every kind of member data, so read a report before you share it.

## Run it on every pull request

Scan a folder from the terminal:

```sh
node cli/scan.mjs ../my-connect-repo --out reports --fail-on critical
```

`--fail-on` takes `critical`, `high`, `medium`, `low` or `never`.

| Exit code | Meaning |
|---|---|
| 0 | No open finding at or above the level |
| 1 | At least one open finding at or above the level |
| 2 | The command was not typed correctly |
| 3 | A check failed to run |

For GitHub Actions, copy `examples/connect-check.yml` to `.github/workflows/` in the repo you want to check. For company use, keep your own copy of this tool inside your organization and pin a commit.

Start with `--fail-on never` for a week or two. Tune the standards, accept what you must, then change to `critical`.

## Keep it up to date

**The app:** run `git pull`, or download the ZIP again, and restart it.

**The AWS facts:** each month, compare `engine/data.js` with the [Amazon Connect release notes](https://docs.aws.amazon.com/connect/latest/adminguide/amazon-connect-release-notes.html) and the [Lambda runtimes page](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html). Then change the date in `DATA_AS_OF` at the top of that file.

**The checks:** they are in `engine/rules-flow.js`, `rules-code.js` and `rules-infra.js`. Copy a similar one, give it a new ID, and add a test for a case it should find and a case it should not. Then run:

```sh
npm test
npm run docs
```

## Solve common problems

| Problem | What to do |
|---|---|
| A blank page, or "Loading the sample project" stays | Start the app with `npm start`. It does not work if you double-click `index.html`. |
| `npm` or `node` is not recognized | Install Node 22 or later, then open a new terminal. |
| "Port 8080 is in use" | Set `PORT` to another number. |
| The team cannot open the address | Use `npm run share`, not `npm start`. Then ask IT to allow Node through the firewall on that port. |
| A flow is not in the flow map | Check that it is the exported JSON with `Actions` and `StartAction`. A flow written inside a `.tf` file is not read. |
| "This file looks like a flow but is not valid JSON" | Export it again. Templates may use `${...}` for values, but not complex template logic. |
| A Lambda file is missing from the count | It needs a function with `handler` in its name, or must use the AWS SDK. Shared helper files are checked for secrets and old addresses only. |
| A diagram has no findings and is not assessed | Save the draw.io file without compression, or use Mermaid. |
| "Files could not be read" | They are pictures, other binary files, or over 8 MB. Split large logs. |
| My standards are gone | They are saved for each browser and address. Export the file and keep it in your repo. |
| A finding is wrong | Accept it with the reason, or change the check. |

## What it does not do

The app looks for known patterns in text. It does not connect to AWS, so it sees the code and not what is deployed. It can miss problems. It does not replace a security review, a penetration test, or legal advice on HIPAA.

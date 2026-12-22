# Ten-minute demo

The app opens on a made-up sample, so nothing from your company is on screen.

| Time | Show | Say |
|---|---|---|
| 0:00 | **Overview**, Sample as built | This project works in a demo. The check says it is not ready to release, and shows where it is weak. |
| 2:00 | **Flow map**, select `get-wait-time`, then `set-queue` | If this one block fails, the member is lost. Each problem here is a person who does not reach us. |
| 4:00 | **Findings**, open "Every queue transfer handles a full queue" | Developers get the line, the reason, the fix and the AWS source. |
| 6:00 | **Latest from AWS** | We can see what has ended, what ends next, and which newer features could replace our own code. |
| 7:30 | Switch to **After fixes** and open **Flow map** | This is the same design after the fixes. Every routing block now has a safe way out. |
| 8:30 | **Architecture review** | These are the questions code cannot answer. We go through them together. |
| 9:15 | **Export**, then the pipeline example | The same checks run on every pull request, so standards do not depend on memory. |

## Questions you may get

**Does our code leave the building?** No. The page reads files in the browser, and its policy blocks requests from its own code.

**Is this AI?** No. The checks are fixed rules, so the same code always gives the same answer.

**Why not only Checkov or Security Hub?** Use them too. They cover AWS resources. They do not read a contact flow and tell you that a full queue drops the member.

**How do we know the rules are right?** Each one links to its source and says whether it is an AWS statement or our own standard.

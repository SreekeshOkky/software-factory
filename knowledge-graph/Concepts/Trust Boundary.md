---
kind: concept
summary: "Two Unix users keep the tracker and code-host tokens away from model output and repo code."
aliases:
  - "Security model"
  - "factory user"
  - "agent user"
tags:
  - "factory/concept"
source:
  - "README.md"
  - "docker/sudoers-factory"
  - "docker/agent-exec"
  - "orchestrator/src/exec.ts"
---

Two Unix users keep the tracker and code-host tokens away from model output and repo code.

| User | Runs | Holds |
| --- | --- | --- |
| `factory` | The orchestrator, API calls, the network clone, the final push | `GH_TOKEN`, `GH_REVIEWER_TOKEN`, `JIRA_API_TOKEN`, `/data` (0700) |
| `agent` | Claude, install, tests, the app, git inside workspaces | Only the Claude token |

## How it holds
- [[Process Execution]] starts agent commands with `sudo -u agent agent-exec`. That is the only command [[Sudo Bridge|sudoers]] allows, and sudo resets the environment.
- A different uid can't read the orchestrator's `/proc/<pid>/environ`.
- [[Workspace]] clones twice, so the agent's copy never sees the token, and pushes with a [[Token-Free Push|git bundle]].
- [[Safe File Access]] keeps the factory from following symlinks that a repo or agent planted in a workspace.
- Leftover agent processes are killed before and after each stage that does work.
- [[Agent Deny Rules]] block pushes and secret reads as a second layer.

> [!warning] Still open
> - Agents have unrestricted outbound network access.
> - The agent can read its own Claude token.
> - With Rovo on, the builder's MCP config holds the Jira credentials during its run.
> - `factory.yml` commands are trusted, because a human reviews them in the onboarding or setup PR. A [[Bootstrap Stage]] build runs them once, as `agent`, before that review.
> - The MCP config directory and the push bundle under `/work` don't go through [[Safe File Access]] yet.
> - Browser agents sign in to the local app with documented test users. Only their instructions limit where they type credentials.
> - Agents can reach any enabled [[Backend Services|backend stack]] and know its test secrets.

Anyone who can put `factory-enabled` on a ticket can trigger code execution, so treat the label as commit access. See [[Untrusted Ticket Text]].

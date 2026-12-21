---
kind: moc
summary: "Entry point to the knowledge graph of the software factory."
aliases:
  - "Index"
  - "Map of Content"
tags:
  - "factory/moc"
source:
  - "README.md"
---

Entry point to the knowledge graph of the software factory.

The software factory is a Docker container that takes tickets from Jira and drives each one to a verified feature with Claude Code agents. [[Code Decides, Agents Produce|Agents write code, comments and verdicts; plain TypeScript makes every workflow decision]].

> [!tip] Where to start
> Read [[Ticket Lifecycle]] for what happens, [[Trust Boundary]] for why it is safe to run, and [[Poll Loop]] for where the code starts. For a visual version open [[Lifecycle.canvas|the lifecycle canvas]] or [[Architecture.canvas|the architecture canvas]].

## The flow

```mermaid
graph LR
    S[Spec Stage] --> A[Build Stage]
    A --> B[Review Stage]
    B --> C[Human Merge Gate]
    C --> D[Close Stage]
    D --> E[Verify Stage]
    E -.-> F[Regression Tests]
    A -.-> G[Blocking and Retry]
    class S,A,B,C,D,E,F,G internal-link;
```

## Map

- **Lifecycle:** [[Ticket Lifecycle]], [[Work Queues]], [[Progress Labels]], [[Blocking and Retry]], [[Human Merge Gate]], [[Ticket Description as Spec]]
- **Stages:** [[Spec Stage]], [[Build Stage]], [[Bootstrap Stage]], [[Publish PR]], [[Review Stage]], [[Close Stage]], [[Verify Stage]], [[Regression Tests]]
- **Agents:** [[Ticket Spec Reviewer]], [[Project Bootstrapper]], [[Ticket Builder]], [[Evidence Capture]], [[PR Reviewer]], [[Ticket Verifier]]
- **Skills:** [[Red-Green Skill]], [[Onboard Repo Skill]], [[Stack References]]
- **Safety:** [[Trust Boundary]], [[Protected Paths]], [[Untrusted Ticket Text]], [[Safe File Access]], [[Agent Deny Rules]], [[Token-Free Push]]
- **Contracts:** [[factory.yml Contract]], [[Factory Config|factory.config.yml]], [[Environment Variables]], [[Tracker Interface]], [[CodeHost Interface]]
- **Running it:** [[Container Image]], [[Backend Services]], [[Preflight]], [[Volumes and Logs]], [[Dry Run]], [[Status Command]], [[Pre-Push Hook]]
- **Extending it:** [[Adding a Tracker]], [[Adding a Code Host]], [[Onboard Repo Skill]]
- **Keeping it current:** [[Updating the Knowledge Graph]], [[CI]]
- **Open questions:** [[Known Gaps]]

## Everything, by kind

![[Knowledge Graph.base#By kind]]

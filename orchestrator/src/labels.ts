/**
 * Labels the factory puts on a ticket to track its progress. Every tracker
 * vendor must be able to store these on a ticket: no spaces, lowercase.
 */
export const LABELS = {
  /** Added by a human, never by the factory: set up a new project in a repo with no factory.yml. */
  bootstrap: "factory-bootstrap",
  building: "factory-building",
  prOpen: "factory-pr-open",
  reviewed: "factory-reviewed",
  merged: "factory-merged",
  blocked: "factory-blocked",
  verified: "factory-verified",
  verifyFailed: "factory-verify-failed",
  specOk: "factory-spec-ok",
  specNeedsWork: "factory-spec-needs-work",
} as const;

export type Labels = typeof LABELS;

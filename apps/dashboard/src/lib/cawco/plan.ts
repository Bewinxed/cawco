/**
 * A session's plan, client side (shapes and rules in core plan.ts): the hub
 * sends each follower a `plan.snapshot` when it subscribes the session or
 * names it in `plan.follow`, then `plan.delta`s, RFC 6902 patches applied in
 * sequence. A delta for anything but the revision held is a gap: nothing is
 * applied, and the hub is asked for the plan whole (`plan.resync`), once per
 * gap.
 */
import {
  type PlanDelta,
  type PlanSnapshot,
  type PlanStepStatus,
  type SessionPlan,
  treeOf,
} from "@cawco/core/plan";
import type { StreamServerMessage } from "@cawco/core/stream";
import { applyPatch } from "rfc6902";
import { SessionPlanSchema } from "#lib/cawco/stored-shapes.js";

/** A session's plan as this tab holds it, and the revision it is at. */
export interface HeldPlan {
  plan: SessionPlan;
  rev: number;
}

/** Sessions whose resync is out: one ask per gap, cleared by the snapshot it brings. */
const asked = new Set<string>();

const gap = (instanceId: string, resync: (instanceId: string) => void) => {
  if (!asked.has(instanceId)) {
    asked.add(instanceId);
    resync(instanceId);
  }
};

/** What a plan frame is read against: what this page follows, and the socket. */
interface PlanPort {
  /** Whether this page follows the session's plan, with its stream or alone. */
  follows: (instanceId: string) => boolean;
  /** Puts a `plan.resync` on the socket. */
  resync: (instanceId: string) => void;
}

/**
 * Takes one socket message if it is a plan frame, and says so. `plans` is
 * the store's map, by session. A frame of a session let go while it was on
 * its way is dropped: kept, it would stand as a plan nothing keeps current.
 */
export function handlePlanMessage(
  plans: Record<string, HeldPlan>,
  message: StreamServerMessage,
  { follows, resync }: PlanPort
): message is PlanDelta | PlanSnapshot {
  if (message.type === "plan.snapshot") {
    const { type: _type, instanceId, rev, ...plan } = message;
    asked.delete(instanceId);
    if (!follows(instanceId)) {
      return true;
    }
    plans[instanceId] = { rev, plan };
    return true;
  }
  if (message.type !== "plan.delta") {
    return false;
  }
  const { instanceId, rev, patch } = message;
  if (!follows(instanceId)) {
    return true;
  }
  const held = plans[instanceId];
  if (held && rev <= held.rev) {
    return true;
  }
  if (!held || rev !== held.rev + 1) {
    gap(instanceId, resync);
    return true;
  }
  // A plain copy of the held plan, which may be the store's proxy, to patch.
  const next = SessionPlanSchema.parse(JSON.parse(JSON.stringify(held.plan)));
  if (applyPatch(next, patch).some((error) => error !== null)) {
    gap(instanceId, resync);
    return true;
  }
  plans[instanceId] = { rev, plan: next };
  return true;
}

/** One row of a plan's tree: a step or a to-do, its children under it. */
export interface PlanNode {
  children: PlanNode[];
  id: string;
  status: PlanStepStatus;
  text: string;
}

/** A plan's steps, as their tree. */
export const stepsTree = (plan: SessionPlan | undefined): PlanNode[] =>
  treeOf(
    (plan?.steps ?? []).map((step) => ({
      depth: step.depth,
      node: {
        id: step.id,
        status: step.status,
        text: step.content,
        children: [],
      },
    }))
  );

/** A task attempt's to-dos, as their tree: ticked is completed. */
export const todosTree = (plan: SessionPlan | undefined): PlanNode[] =>
  treeOf(
    (plan?.todos ?? []).map((todo) => ({
      depth: todo.depth,
      node: {
        id: todo.id ?? todo.path,
        status: todo.done ? ("completed" as const) : ("pending" as const),
        text: todo.text,
        children: [],
      },
    }))
  );

/** The plan has something to show: steps, or a task's to-dos. */
export const planShows = (plan: SessionPlan | undefined): boolean =>
  !!plan && (plan.steps.length > 0 || todosTree(plan).length > 0);

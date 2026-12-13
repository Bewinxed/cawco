/**
 * A project as the hub answers it (`GET /api/projects`, hub project-out.ts
 * `createProjectOut`) and sends it whole to each dashboard as its socket
 * opens (the greeting's `projects` frame, frames.ts): one type for the hub
 * that makes it and every page that reads it.
 */
import type { ProjectAtLimit } from "./accounts";
import type { ProjectCap } from "./areas";
import type { HarnessKind } from "./harness/kinds";
import type { LandsMode } from "./injected";
import type { OutsiderRule } from "./outsiders";
import type { PlaceProject } from "./place-nesting";

/**
 * Where a project's files are (place): a checkout on a machine, a
 * delegate's workspace while it lives or is held, or the project's folder on
 * the hub.
 */
export interface ProjectPlace {
  createdAt: string;
  /** The checkout's folder has stood at its path: a start there never makes it again (hub launches.ts `placeHolding`). */
  found: boolean;
  id: string;
  /** The project's primary checkout: exactly one once it has any. */
  isPrimary: boolean;
  /** A `hub` place is the project's folder on the hub (machine `hub`, path `projects/<id>`). */
  kind: "checkout" | "hub";
  /** A folder Locate folder pointed it at with its machine away, held until that machine can read it; null: none. */
  locateTo: string | null;
  machineId: string;
  /** CawCo made the checkout's folder (a move's clone): a delete with its files removes it; any other stays on disk. */
  made: boolean;
  /** The checkout's folder has gone: its machine found none at its path when it last looked. */
  missing: boolean;
  path: string;
  projectId: string;
  /** A checkout's live projects whose checkout holds it: a delete with its files takes their files there too (core place-nesting.ts). */
  within: PlaceProject[];
}

/**
 * A project the hub knows about (`GET /api/projects`). `places` holds every
 * place, its primary checkout first, then its folder on the hub; read the
 * primary with `primaryPlaceOf` (project-membership.ts).
 */
export interface ProjectRow {
  /** The account its sessions start on when a start names none (hub project-edit.ts); null: the fleet's routing. */
  account: string | null;
  /** What its sessions on {@link account} do at that account's limit. */
  accountAtLimit: ProjectAtLimit;
  /** The area it sits in, as the hub's row names it (home/areas.svelte.ts `areaIdOf`); null for none. */
  areaId?: string | null;
  /** Its spend cap as it stands, kept by `project.cap` frames; null: none. */
  cap?: ProjectCap | null;
  /** The harness its Caw runs on. */
  cawHarness: HarnessKind;
  /** The model its Caw runs; null: its harness's default. */
  cawModel: string | null;
  /**
   * Its Caw's session, once the hub has started one; null before and after
   * one is retired. Read again on `projects.changed`, which the hub sends as
   * it changes (caw.ts `setLead`).
   */
  conversationInstanceId: string | null;
  createdAt: string;
  /** Its events reach its conversation (made with Caw: on). */
  eventsOn: boolean;
  id: string;
  /** Where its attempts land when their task says nothing. */
  lands: LandsMode;
  /** The connection that signs in to {@link lfsUrl}; null with it. */
  lfsConnection: string | null;
  /** Where its large files live, an LFS endpoint; null: each repository's origin's own LFS. */
  lfsUrl: string | null;
  /** Its links, one per repository, `host/owner/repo`, oldest first. */
  links: string[];
  name: string;
  /**
   * The title of its newest task (the highest id), null with none: what a
   * Caw with no focus of its own stands for in the sidebar (the dashboard's
   * caw-title.ts `cawTitle`). Read again on `projects.changed`, which the hub sends as it
   * changes (server.ts `tasksMoved`). Absent from a hub before it.
   */
  newestTask?: string | null;
  /** What an issue or comment from an outsider does (hub outsiders.ts): held in Needs you, or a session started. */
  outsiders: OutsiderRule;
  places: ProjectPlace[];
  /** Its primary checkout's id; null while it has none (a New project before its place is picked). */
  primaryPlaceId: string | null;
}

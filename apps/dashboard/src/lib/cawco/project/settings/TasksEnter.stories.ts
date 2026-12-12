/**
 * Where tasks live, read alone: the three homes with their marks.
 */

import { inSettingsCard } from "./fixtures/section-frame";
import { shellFrame } from "./fixtures/shell-seed";
import { stageArgs } from "./fixtures/stage-args";
import TasksEnter from "./TasksEnter.svelte";

export default {
  ...shellFrame,
  decorators: [inSettingsCard("tasks")],
  title: "Where tasks live",
  component: TasksEnter,
  args: { ...stageArgs("At rest"), syncing: false, onsync: () => undefined },
};

/** Tasks live in the project's own files. */
export const LocalFiles = {};

/** Synced with GitHub Issues, matched four minutes ago. */
export const SyncedWithGitHub = {
  args: {
    ...stageArgs("Tied to GitHub, in step"),
    syncing: false,
    onsync: () => undefined,
  },
};

/** Synced with GitHub, the hub just added two Status options its Project lacked: said under the tie. */
export const StatusOptionsAdded = {
  args: {
    ...stageArgs("GitHub Status options added"),
    syncing: false,
    onsync: () => undefined,
  },
};

/** Synced with GitHub into CawCo only: issues come in as tasks, and nothing goes back. */
export const IntoCawcoOnly = {
  args: {
    ...stageArgs("Tied to GitHub, into CawCo only"),
    syncing: false,
    onsync: () => undefined,
  },
};

/** Synced into CawCo only, Change sync pressed: the setup opens on the tie's own direction. */
export const ChangingDirection = {
  args: {
    ...stageArgs("Tied to GitHub, into CawCo only"),
    syncing: false,
    onsync: () => undefined,
    opening: "github",
  },
};

/** Pressed on GitHub Issues: its setup open, the repository picked in the New session form's picker. */
export const SettingUpGitHub = {
  args: { opening: "github" },
};

/** Pressed on Linear: its setup open, a sign-in and a team to pick. */
export const SettingUpLinear = {
  args: { opening: "linear" },
};

/** Synced with GitHub, I pressed Local files: it says what stops before it does. */
export const LeavingGitHub = {
  args: {
    ...stageArgs("Tied to GitHub, in step"),
    syncing: false,
    onsync: () => undefined,
    opening: "files",
  },
};

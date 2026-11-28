/**
 * What the one file view (dashboard files/viewer/) and the servers of a
 * file's bytes say to each other, beside the bytes themselves: plain names,
 * so the browser's side carries nothing more.
 *
 * A workbook is never shown with the values it was saved with (tsk-587
 * D12): its view asks for its bytes with {@link CALCULATED_HEADER}, and
 * every server of a file (the hub's project folder, its attachments and
 * task outputs, a folder preview, a machine's preview) answers a workbook
 * asked so with its calculated copy (core office-calculated.ts), naming in
 * {@link UNCALCULATED_HEADER} the cells the calculation could not work
 * out. A download or a tab of its own asks for nothing and gets the file
 * as it is.
 */

/** The view's ask for a workbook's calculated copy, its value {@link CALCULATED}. */
export const CALCULATED_HEADER = "x-cawco-file-view";
export const CALCULATED = "calculated";

/**
 * On a calculated copy's answer: the cells whose formula the calculation
 * could not work out (each keeps the value the file saved, or none), as a
 * JSON array of their addresses (`Sheet1!B4`), at most
 * {@link UNCALCULATED_MOST} of them.
 */
export const UNCALCULATED_HEADER = "x-cawco-uncalculated";
// @limit measured: a header line stays far under the 8 KiB most proxies take; 200 addresses of ~20 bytes is 4 KiB
export const UNCALCULATED_MOST = 200;

/** The element a preview's page of one file mounts the view on (core file-viewer.ts, dashboard files/viewer/file.ts), the file on its data. */
export const FILE_VIEW_MOUNT_ID = "cawco-file-view";

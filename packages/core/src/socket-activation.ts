import { dlopen, FFIType, type Pointer, ptr, toArrayBuffer } from "bun:ffi";

/** The first descriptor systemd passes (sd_listen_fds(3) `SD_LISTEN_FDS_START`). */
const SD_LISTEN_FDS_START = 3;
/** sd_listen_fds(3)'s name for a descriptor the service manager named none. */
const UNNAMED = "unknown";
/** launch_activate_socket(3): "[ENOENT] The socket name specified does not exist in the caller's launchd.plist(5)." */
const ENOENT = 2;
/** launch_activate_socket(3): "[ESRCH] The calling process is not managed by launchd(8)." */
const ESRCH = 3;

/** No socket under a name: `ENOENT`, which a caller reads as the socket's absence (dashboard serve.ts `collectWanted`, agent gateway-socket.ts). */
const noSocket = (message: string): Error =>
  Object.assign(new Error(message), { code: "ENOENT" });

/** Whether `error` is {@link handedSockets} finding no socket under the name. */
export const noSocketHanded = (error: unknown): boolean =>
  error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT";

/**
 * Every listening socket the service manager passed under `name`, in the
 * order its unit names them: one per address the socket listens on (the
 * dashboard's, cli service.ts `dashboardSockets`; the agent's gateway, agent
 * gateway-socket.ts). systemd passes `LISTEN_FDS` descriptors from 3, each
 * named in `LISTEN_FDNAMES` (sd_listen_fds(3)); launchd returns a socket
 * entry's descriptors from launch_activate_socket(3). A process the manager
 * handed nothing (started by hand, or its unit names no socket) throws
 * {@link noSocket}.
 */
export function handedSockets(name: string): number[] {
  if (process.platform === "linux") {
    const count = Number(process.env.LISTEN_FDS);
    if (Number(process.env.LISTEN_PID) !== process.pid || !(count > 0)) {
      throw noSocket(
        `No socket named ${name} was handed to this process: its service manager passed none (LISTEN_FDS)`
      );
    }
    // A descriptor with no name in LISTEN_FDNAMES is named "unknown"
    // (sd_listen_fds(3), Special names: "The process received no name for the
    // specific file descriptor from the service manager"), never every name.
    const names = process.env.LISTEN_FDNAMES?.split(":") ?? [];
    const fds = Array.from(
      { length: count },
      (_, index) => SD_LISTEN_FDS_START + index
    ).filter((_, index) => (names[index] ?? UNNAMED) === name);
    if (fds.length === 0) {
      throw noSocket(
        `No socket named ${name} was handed to this process (LISTEN_FDNAMES=${process.env.LISTEN_FDNAMES})`
      );
    }
    return fds;
  }
  if (process.platform !== "darwin") {
    throw new Error("Socket activation requires Linux or macOS");
  }
  const library = dlopen("/usr/lib/libSystem.B.dylib", {
    launch_activate_socket: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.ptr],
      returns: FFIType.i32,
    },
    free: { args: [FFIType.ptr], returns: FFIType.void },
  });
  const descriptors = new BigUint64Array(1);
  const count = new BigUint64Array(1);
  const error = library.symbols.launch_activate_socket(
    ptr(Buffer.from(`${name}\0`)),
    ptr(descriptors),
    ptr(count)
  );
  if (error === ENOENT || error === ESRCH) {
    throw noSocket(
      error === ENOENT
        ? `launchd holds no socket named ${name} for this job`
        : `No socket named ${name} was handed to this process: launchd did not start it`
    );
  }
  if (error !== 0) {
    throw new Error(`launch_activate_socket(${name}) failed: errno ${error}`);
  }
  const address = Number(descriptors[0]) as Pointer;
  try {
    const result = [
      ...new Int32Array(toArrayBuffer(address, 0, Number(count[0]) * 4)),
    ];
    if (result.length === 0) {
      throw noSocket(`launchd passed no socket named ${name}`);
    }
    return result;
  } finally {
    library.symbols.free(address);
    library.close();
  }
}

import { WS_METHODS } from "@t3tools/contracts";
import {
  createAtomCommandScheduler,
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
} from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";

const commandScheduler = createAtomCommandScheduler();

/** ACE workspace reads and writes; every call goes through the environment's server. */
export const aceEnvironment = {
  status: createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "environment-data:ace:status",
    tag: WS_METHODS.aceStatus,
    staleTimeMs: 5 * 60_000,
  }),
  read: createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "environment-data:ace:read",
    tag: WS_METHODS.aceRead,
    staleTimeMs: 30_000,
  }),
  setConfig: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:ace:set-config",
    tag: WS_METHODS.aceSetConfig,
    scheduler: commandScheduler,
  }),
  clearConfig: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:ace:clear-config",
    tag: WS_METHODS.aceClearConfig,
    scheduler: commandScheduler,
  }),
  write: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:ace:write",
    tag: WS_METHODS.aceWrite,
    scheduler: commandScheduler,
  }),
};

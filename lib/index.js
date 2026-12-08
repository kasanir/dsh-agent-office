/**
 * Host half of `dsh-agent-office`.
 *
 * Registers one session projection (`agentOffice`) that republishes Agent Teams
 * chat from the Lead session log to the browser. The whole visual lives in the
 * browser bundle (`./client`); this half owns no files, no network, and no
 * configuration.
 */
import { createOfficeProjectionDefinition } from '../src/host-projection.js';

export const name = 'dsh-agent-office';

/** The projection registry must be present; without it the office has no chat. */
export const inject = ['sessionProjections'];

/**
 * Install the office projection on this plugin's fiber.
 * @param ctx - host plugin context.
 */
export function apply(ctx) {
  // `register` returns a disposer; yielding it into an effect on THIS fiber is
  // what removes the unit (and its cells) when the plugin row unloads or HMR
  // reloads it. Without the wrapper the registry's own effect outlives us and a
  // stateVersion bump would throw on the next reload.
  ctx.effect(
    () => ctx.sessionProjections.register(createOfficeProjectionDefinition()),
    'dsh-agent-office: session projection',
  );
  ctx.logger?.info?.('dsh-agent-office: agentOffice projection registered');
}

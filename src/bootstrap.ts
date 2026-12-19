/**
 * Behind an HTTPS proxy (Claude Code cloud sessions, some corporate networks),
 * Node's built-in fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 was set
 * before the process started. Every SDK used here calls fetch, so without this
 * the first API call fails in a confusing way.
 *
 * `ensureProxyAwareNode` restarts the current command once with the flag set.
 * It does nothing when there is no proxy, or when the flag is already there.
 */
import {spawnSync} from 'node:child_process';

export function ensureProxyAwareNode(): void {
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  if (!proxy || process.env.NODE_USE_ENV_PROXY === '1') return;
  const result = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: 'inherit',
    // NODE_OPTIONS is inherited by the worker processes the renderer starts, which would otherwise warn too.
    env: {...process.env, NODE_USE_ENV_PROXY: '1', NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --disable-warning=UNDICI-EHPA`.trim()},
  });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}

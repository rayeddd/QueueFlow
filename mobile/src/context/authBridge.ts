/**
 * Direct Firebase Auth runtime bridge helper for development and test harnesses.
 * Exposes runtime authentication state on window.__QUEUEFLOW_AUTH__ with strict ownership checks.
 */

export interface AuthBridgeInstance {
  getState: () => { initialized: boolean; uid: string | null };
  readonly initialized: boolean;
  readonly uid: string | null;
}

export function createAuthBridge(
  isMounted: () => boolean,
  isObserverCompleted: () => boolean,
  getCurrentUid: () => string | null
): AuthBridgeInstance {
  return {
    getState: () => ({
      initialized: isMounted() && isObserverCompleted(),
      uid: isMounted() ? (getCurrentUid() ?? null) : null,
    }),
    get initialized() {
      return isMounted() && isObserverCompleted();
    },
    get uid() {
      return isMounted() ? (getCurrentUid() ?? null) : null;
    },
  };
}

export function registerAuthBridge(globalTarget: unknown, bridge: AuthBridgeInstance): void {
  if (typeof globalTarget === 'object' && globalTarget !== null) {
    (globalTarget as Record<string, unknown>).__QUEUEFLOW_AUTH__ = bridge;
  }
}

export function cleanupAuthBridge(globalTarget: unknown, bridge: AuthBridgeInstance): void {
  if (
    typeof globalTarget === 'object' &&
    globalTarget !== null &&
    (globalTarget as Record<string, unknown>).__QUEUEFLOW_AUTH__ === bridge
  ) {
    delete (globalTarget as Record<string, unknown>).__QUEUEFLOW_AUTH__;
  }
}

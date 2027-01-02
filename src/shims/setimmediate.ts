type ImmediateCallback = (...args: unknown[]) => void;
interface SetImmediateHost {
  setImmediate?: (callback: ImmediateCallback, ...args: unknown[]) => unknown;
}

const host = globalThis as unknown as SetImmediateHost;

if (typeof host.setImmediate !== 'function') {
  host.setImmediate = (callback, ...args) => setTimeout(callback, 0, ...args);
}

export default host.setImmediate;

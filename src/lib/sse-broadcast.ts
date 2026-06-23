import { EventEmitter } from 'node:events';

class SseBroadcast extends EventEmitter {
  notify(name: string): void {
    this.emit(`doc:${name}`);
  }
}

export const sseBroadcast = new SseBroadcast();
sseBroadcast.setMaxListeners(1000);

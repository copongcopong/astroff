/** Serialized version vector as plain object for network transport. */
export type VersionVectorRecord = Record<string, number>;

export interface SyncPullInput {
  documentName: string;
  clientVersion: VersionVectorRecord;
}

export interface SyncPullOutput {
  mode: 'full' | 'delta';
  snapshot?: number[];
  updates?: number[];
  version: VersionVectorRecord;
}

export interface SyncPushInput {
  documentName: string;
  updates: number[];
}

export interface SyncPushOutput {
  version: VersionVectorRecord;
}

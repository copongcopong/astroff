declare module 'astro:actions' {
  export function defineAction<T>(opts: {
    input?: any;
    accept?: 'form' | 'json';
    handler: (input: any, context: any) => any;
  }): any;
  export class ActionError extends Error {
    code: string;
    status: number;
    constructor(params: { message?: string; code: string; stack?: string });
  }
  export const actions: Record<string, any>;
}

declare module 'astro/zod' {
  import * as z from 'zod/v4';
  export * from 'zod/v4';
  export { z };
}

// For tsgo only: the engine's own types are not visible to the repo, so this names the part of them hooks/mod.ts uses.
// `claude plugin validate plugins/bot-2ch-memory` checks mod.ts against the real ones. $ is never here: mod.ts only hands it on.
declare module 'claude-code' {
  type Block = { readonly name: string; readonly text: string };

  type Events = {
    'session.start': { readonly input: object; readonly result: object };
    'prompt.context': { readonly input: { readonly blocks: readonly Block[] }; readonly result: { readonly blocks: readonly Block[] } };
    'prompt.submit': { readonly input: { readonly text: string; readonly isMeta?: true; readonly command?: unknown }; readonly result: object };
    'tool.call': { readonly input: { readonly tool: string } & Readonly<Record<string, unknown>>; readonly result: object };
    'turn.complete': { readonly input: { readonly answer: string; readonly agentId?: string; readonly usage?: { readonly model: string } }; readonly result: object };
  };

  type Hook<N extends keyof Events> = ($: never, e: Events[N]['input'], next: (e: Events[N]['input']) => Promise<Events[N]['result']>) => Promise<Events[N]['result']>;

  export type On = <N extends keyof Events>(event: N, hook: Hook<N>) => void;

  export type Register = (on: On, options: Readonly<Record<string, unknown>>) => unknown;
}

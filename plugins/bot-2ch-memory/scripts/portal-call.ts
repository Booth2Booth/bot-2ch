import type { ToolError } from './mcp.ts';
import { err, type Result } from './result.ts';

/** One MCPClient.call through the Portal (specs/memory-auth.qnt `Proc`): renewed / reopened allow one retry each. */
export type CallState =
  | { readonly kind: 'needToken' }
  | { readonly kind: 'needSession'; readonly token: string; readonly renewed: boolean; readonly reopened: boolean }
  | { readonly kind: 'calling'; readonly token: string; readonly sessionID: string; readonly renewed: boolean; readonly reopened: boolean }
  | { readonly kind: 'renewing'; readonly rejected: string; readonly sessionID: string | null; readonly reopened: boolean }
  | { readonly kind: 'done'; readonly result: Result<unknown, ToolError> };

export type CallEvent =
  /** refreshed: getting this token already spent the call's one refresh (quint counts the refresh at start). */
  | { readonly kind: 'token'; readonly token: string; readonly refreshed: boolean }
  | { readonly kind: 'notLoggedIn' }
  | { readonly kind: 'refreshFailed' }
  | { readonly kind: 'session'; readonly sessionID: string }
  | { readonly kind: 'answered'; readonly result: Result<unknown, ToolError> }
  | { readonly kind: 'unauthorizedAnswer' }
  | { readonly kind: 'sessionMissing' };

export type CallEffect =
  | { readonly kind: 'getToken' }
  | { readonly kind: 'renew'; readonly rejected: string }
  | { readonly kind: 'loadOrOpenSession'; readonly token: string }
  | { readonly kind: 'reopenSession'; readonly token: string }
  | { readonly kind: 'call'; readonly token: string; readonly sessionID: string }
  | { readonly kind: 'finish'; readonly result: Result<unknown, ToolError> };

export type PendingEffect = Exclude<CallEffect, { readonly kind: 'finish' }>;

const NOT_LOGGED_IN: CallState = { kind: 'done', result: err({ kind: 'unauthorized', reason: 'notLoggedIn' }) };
const SESSION_GONE: CallState = { kind: 'done', result: err({ kind: 'http', status: 404 }) };
const REFRESH_UNFINISHED: CallState = { kind: 'done', result: err({ kind: 'network', message: 'the token refresh did not finish' }) };

// An event the state cannot take ends the call, so the driver always terminates.
const unexpected = (event: CallEvent, state: CallState): CallState => ({ kind: 'done', result: err({ kind: 'protocol', message: `unexpected ${event.kind} while ${state.kind}` }) });

type Rejected = { readonly token: string; readonly sessionID: string | null; readonly renewed: boolean; readonly reopened: boolean };

const afterUnauthorized = (from: Rejected): CallState => (from.renewed ? NOT_LOGGED_IN : { kind: 'renewing', rejected: from.token, sessionID: from.sessionID, reopened: from.reopened });

const fromNeedToken = (state: CallState & { readonly kind: 'needToken' }, event: CallEvent): CallState => {
  switch (event.kind) {
    case 'token':
      return { kind: 'needSession', token: event.token, renewed: event.refreshed, reopened: false };
    case 'notLoggedIn':
      return NOT_LOGGED_IN;
    case 'refreshFailed':
      return REFRESH_UNFINISHED;
    case 'session':
    case 'answered':
    case 'unauthorizedAnswer':
    case 'sessionMissing':
      return unexpected(event, state);
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const fromNeedSession = (state: CallState & { readonly kind: 'needSession' }, event: CallEvent): CallState => {
  switch (event.kind) {
    case 'session':
      return { kind: 'calling', token: state.token, sessionID: event.sessionID, renewed: state.renewed, reopened: state.reopened };
    case 'answered':
      return { kind: 'done', result: event.result };
    case 'unauthorizedAnswer':
      return afterUnauthorized({ ...state, sessionID: null });
    case 'token':
    case 'notLoggedIn':
    case 'refreshFailed':
    case 'sessionMissing':
      return unexpected(event, state);
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const fromCalling = (state: CallState & { readonly kind: 'calling' }, event: CallEvent): CallState => {
  switch (event.kind) {
    case 'answered':
      return { kind: 'done', result: event.result };
    case 'unauthorizedAnswer':
      return afterUnauthorized(state);
    case 'sessionMissing':
      return state.reopened ? SESSION_GONE : { kind: 'needSession', token: state.token, renewed: state.renewed, reopened: true };
    case 'token':
    case 'notLoggedIn':
    case 'refreshFailed':
    case 'session':
      return unexpected(event, state);
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const fromRenewing = (state: CallState & { readonly kind: 'renewing' }, event: CallEvent): CallState => {
  switch (event.kind) {
    case 'token':
      return state.sessionID === null
        ? { kind: 'needSession', token: event.token, renewed: true, reopened: state.reopened }
        : { kind: 'calling', token: event.token, sessionID: state.sessionID, renewed: true, reopened: state.reopened };
    case 'notLoggedIn':
      return NOT_LOGGED_IN;
    case 'refreshFailed':
      return REFRESH_UNFINISHED;
    case 'session':
    case 'answered':
    case 'unauthorizedAnswer':
    case 'sessionMissing':
      return unexpected(event, state);
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: CallState, event: CallEvent): CallState => {
  switch (state.kind) {
    case 'needToken':
      return fromNeedToken(state, event);
    case 'needSession':
      return fromNeedSession(state, event);
    case 'calling':
      return fromCalling(state, event);
    case 'renewing':
      return fromRenewing(state, event);
    case 'done':
      return state;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: CallState): CallEffect => {
  switch (state.kind) {
    case 'needToken':
      return { kind: 'getToken' };
    case 'needSession':
      return state.reopened ? { kind: 'reopenSession', token: state.token } : { kind: 'loadOrOpenSession', token: state.token };
    case 'calling':
      return { kind: 'call', token: state.token, sessionID: state.sessionID };
    case 'renewing':
      return { kind: 'renew', rejected: state.rejected };
    case 'done':
      return { kind: 'finish', result: state.result };
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

const step = async (state: CallState, perform: (effect: PendingEffect) => Promise<CallEvent>): Promise<Result<unknown, ToolError>> => {
  const effect = fx(state);
  if (effect.kind === 'finish') return effect.result;
  return step(transition(state, await perform(effect)), perform);
};

/** The driver: runs fx's effect, feeds its event back, until the call is done. */
export const driveCall = (perform: (effect: PendingEffect) => Promise<CallEvent>): Promise<Result<unknown, ToolError>> => step({ kind: 'needToken' }, perform);

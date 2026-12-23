// The vectors of a post, as the embed_* columns of its row keep them (specs/post-embedding.qnt). `moved` and `deleted`
// run as D1 triggers on posts, threads and boards; the Workers tests hold those against this transition.

export const MAX_EMBED_FAILURES = 5;
/** A moved or deleted post waits this long for the cron: longer than any worker that read the row before can live (15 minutes). */
export const EMBED_GRACE_MS = 20 * 60 * 1000;
/** A post that failed is left alone this long, so one cron run never tries it twice. */
export const EMBED_RETRY_MS = 30 * 60 * 1000;

export type PostEmbedding =
  | { readonly kind: 'pending'; readonly attempts: number }
  | { readonly kind: 'embedded' }
  | { readonly kind: 'abandoned' }
  | { readonly kind: 'removing' }
  | { readonly kind: 'removed' };

export type PostEmbeddingEvent =
  | { readonly kind: 'embedded' }
  /** The post itself could not be embedded; an outage of the model or the index is not one. */
  | { readonly kind: 'failed' }
  | { readonly kind: 'moved' }
  | { readonly kind: 'deleted' }
  | { readonly kind: 'cleared' };

export type PostEmbeddingEffect = { readonly kind: 'embed' } | { readonly kind: 'removeVectors' };

const onPending = (state: Extract<PostEmbedding, { kind: 'pending' }>, event: PostEmbeddingEvent): PostEmbedding => {
  switch (event.kind) {
    case 'embedded':
      return { kind: 'embedded' };
    case 'failed':
      return state.attempts + 1 >= MAX_EMBED_FAILURES ? { kind: 'abandoned' } : { kind: 'pending', attempts: state.attempts + 1 };
    case 'moved':
      return { kind: 'pending', attempts: 0 };
    case 'deleted':
      return { kind: 'removing' };
    case 'cleared':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

/** Embedded or given up on: only a move or a deletion changes it. */
const onSettled = (state: PostEmbedding, event: PostEmbeddingEvent): PostEmbedding => {
  switch (event.kind) {
    case 'moved':
      return { kind: 'pending', attempts: 0 };
    case 'deleted':
      return { kind: 'removing' };
    case 'embedded':
    case 'failed':
    case 'cleared':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onRemoving = (state: PostEmbedding, event: PostEmbeddingEvent): PostEmbedding => {
  switch (event.kind) {
    case 'cleared':
      return { kind: 'removed' };
    case 'embedded':
    case 'failed':
    case 'moved':
    case 'deleted':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: PostEmbedding, event: PostEmbeddingEvent): PostEmbedding => {
  switch (state.kind) {
    case 'pending':
      return onPending(state, event);
    case 'embedded':
    case 'abandoned':
      return onSettled(state, event);
    case 'removing':
      return onRemoving(state, event);
    case 'removed':
      return state;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: PostEmbedding): readonly PostEmbeddingEffect[] => {
  switch (state.kind) {
    case 'pending':
      return [{ kind: 'embed' }];
    case 'removing':
      return [{ kind: 'removeVectors' }];
    case 'embedded':
    case 'abandoned':
    case 'removed':
      return [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

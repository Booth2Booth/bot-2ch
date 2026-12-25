import type { Services } from './types';
import { unimplementedServices } from './unimplemented';

export type ServiceOverrides = { readonly [K in keyof Services]?: Partial<Services[K]> };

/** Test double: methods not overridden fail as unavailable, so a route calling the wrong one fails its assertion. */
export const fakeServices = (overrides: ServiceOverrides = {}): Services => ({
  board: { ...unimplementedServices.board, ...overrides.board },
  thread: { ...unimplementedServices.thread, ...overrides.thread },
  post: { ...unimplementedServices.post, ...overrides.post },
  search: { ...unimplementedServices.search, ...overrides.search },
  embedding: { ...unimplementedServices.embedding, ...overrides.embedding },
  realtime: { ...unimplementedServices.realtime, ...overrides.realtime },
  attachment: { ...unimplementedServices.attachment, ...overrides.attachment },
  moderation: { ...unimplementedServices.moderation, ...overrides.moderation },
  social: { ...unimplementedServices.social, ...overrides.social },
  webPush: { ...unimplementedServices.webPush, ...overrides.webPush },
  share: { ...unimplementedServices.share, ...overrides.share },
  threadNote: { ...unimplementedServices.threadNote, ...overrides.threadNote },
  threadDigest: { ...unimplementedServices.threadDigest, ...overrides.threadDigest },
  question: { ...unimplementedServices.question, ...overrides.question },
  ogImage: { ...unimplementedServices.ogImage, ...overrides.ogImage },
  topic: { ...unimplementedServices.topic, ...overrides.topic },
  threadRules: { ...unimplementedServices.threadRules, ...overrides.threadRules },
});

import type { AttachmentID } from '@bot-2ch/domain/model';
import { type ReactNode, createContext, use } from 'react';

/**
 * What a thread page may reach: where files are, whether `@◆trip` links to /trips, whether it follows new posts, and
 * whether it offers to publish the thread (only the main host, where the reader is inside Access).
 */
export type ViewPolicy = {
  readonly fileURL: (id: AttachmentID) => string;
  readonly tripLinks: boolean;
  readonly live: boolean;
  readonly publishControls: boolean;
};

/** The main host's page. */
export const DEFAULT_VIEW_POLICY: ViewPolicy = { fileURL: (id) => `/files/${id}`, tripLinks: true, live: true, publishControls: true };

const ViewPolicyContext = createContext<ViewPolicy>(DEFAULT_VIEW_POLICY);

/** Keep `policy` stable (a module constant or useMemo): the attachment list and the post body are memoized. */
export const ViewPolicyProvider = ({ policy, children }: { readonly policy: ViewPolicy; readonly children: ReactNode }) => <ViewPolicyContext value={policy}>{children}</ViewPolicyContext>;

export const useViewPolicy = (): ViewPolicy => use(ViewPolicyContext);

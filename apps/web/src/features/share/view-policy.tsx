import type { AttachmentID } from '@bot-2ch/domain/model';
import { type ReactNode, createContext, use } from 'react';

/**
 * What a thread page may reach: where files are, whether `@◆trip` links to /trips, whether it follows new posts,
 * whether it offers to publish the thread or (to an admin) to delete it and its posts, whether an installed app
 * shows 戻る, and whether the thread's digest shows. The last four are for the main host alone, inside Access.
 * `mayWithhold`: the host answers 404 for a file it cannot make fit for the public.
 */
export type ViewPolicy = {
  readonly fileURL: (id: AttachmentID) => string;
  readonly tripLinks: boolean;
  readonly live: boolean;
  readonly publishControls: boolean;
  readonly adminControls: boolean;
  readonly backButton: boolean;
  readonly digest: boolean;
  readonly mayWithhold: boolean;
};

/** The main host's page. */
export const DEFAULT_VIEW_POLICY: ViewPolicy = {
  fileURL: (id) => `/files/${id}`,
  tripLinks: true,
  live: true,
  publishControls: true,
  adminControls: true,
  backButton: true,
  digest: true,
  mayWithhold: false,
};

const ViewPolicyContext = createContext<ViewPolicy>(DEFAULT_VIEW_POLICY);

/** Keep `policy` stable (a module constant or useMemo): the attachment list and the post body are memoized. */
export const ViewPolicyProvider = ({ policy, children }: { readonly policy: ViewPolicy; readonly children: ReactNode }) => <ViewPolicyContext value={policy}>{children}</ViewPolicyContext>;

export const useViewPolicy = (): ViewPolicy => use(ViewPolicyContext);

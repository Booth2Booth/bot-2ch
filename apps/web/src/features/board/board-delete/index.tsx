import type { BoardSlug } from '@bot-2ch/domain/model';
import { IconButton } from '@bot-2ch/ui/icon-button';
import { TrashIcon } from '@bot-2ch/ui/icons';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useApiClient } from '../../api/api-context';
import { viewerQueryOptions } from '../../api/queries';
import { DeleteDialog, useDeleteControl } from '../../moderation/delete-control/delete-dialog';
import { boardWords } from '../../moderation/delete-control/words';
import * as styles from './styles.css';

type Props = { readonly board: BoardSlug; readonly title: string };

const TRIGGER = (
  <IconButton size="lg" aria-label="Delete board" tooltip="Delete board">
    <TrashIcon size={14} />
  </IconButton>
);

const BoardDeleteDialog = ({ board, title }: Props) => {
  const control = useDeleteControl();
  const words = useMemo(() => boardWords(title), [title]);
  const opener = useMemo(() => ({ trigger: TRIGGER, target: { kind: 'board', board } as const }), [board]);
  const confirm = useMemo(() => ({ text: board, label: `Type the board ID “${board}” to confirm` }), [board]);
  return (
    <div className={styles.root}>
      <DeleteDialog control={control} words={words} opener={opener} confirm={confirm} />
    </div>
  );
};

/** "Delete board" for admins only (GET /api/viewer); everyone else sees nothing, and the server checks again. */
export const BoardDeleteAction = ({ board, title }: Props) => {
  const client = useApiClient();
  const { data } = useQuery(viewerQueryOptions(client));
  // Keyed by the slug: a dialog open on one board does not follow the reader to another.
  return data?.admin === true ? <BoardDeleteDialog key={board} board={board} title={title} /> : null;
};

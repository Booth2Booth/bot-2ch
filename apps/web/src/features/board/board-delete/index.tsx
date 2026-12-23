import type { BoardSlug } from '@bot-2ch/domain/model';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { TrashIcon } from '../../../components/icon';
import { IconButton } from '../../../components/icon-button';
import { useApiClient } from '../../api/api-context';
import { viewerQueryOptions } from '../../api/queries';
import { DeleteDialog } from '../../moderation/delete-control/delete-dialog';
import { useDeleteControl } from '../../moderation/delete-control/use-delete-control';
import { boardWords } from '../../moderation/delete-control/words';

type Props = { readonly board: BoardSlug; readonly title: string };

const TRIGGER = (
  <IconButton label="Delete board">
    <TrashIcon />
  </IconButton>
);

const BoardDeleteDialog = ({ board, title }: Props) => {
  const control = useDeleteControl();
  const words = useMemo(() => boardWords(title), [title]);
  const opener = useMemo(() => ({ trigger: TRIGGER, target: { kind: 'board', board } as const }), [board]);
  const confirm = useMemo(() => ({ text: board, label: `Type the board ID “${board}” to confirm` }), [board]);
  return <DeleteDialog control={control} words={words} opener={opener} confirm={confirm} />;
};

/** "Delete board" for admins only (GET /api/viewer); everyone else sees nothing, and the server checks again. */
export const BoardDeleteAction = ({ board, title }: Props) => {
  const client = useApiClient();
  const { data } = useQuery(viewerQueryOptions(client));
  // Keyed by the slug: a dialog open on one board does not follow the reader to another.
  return data?.admin === true ? <BoardDeleteDialog key={board} board={board} title={title} /> : null;
};

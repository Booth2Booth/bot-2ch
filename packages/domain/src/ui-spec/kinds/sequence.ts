import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { UI_LIMITS, VALUES_PER_DIAGRAM_ITEM } from '../ui-spec';

const participantID = z.string().min(1).max(40);
const label = z.string().min(1).max(40);

const step = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('message'), from: participantID, to: participantID, label, line: z.enum(['solid', 'dashed']).optional() }),
  z.object({ kind: z.literal('note'), over: z.array(participantID).min(1).max(2), text: z.string().min(1).max(120) }),
]);

type Step = z.output<typeof step>;
type Reference = { readonly path: readonly (string | number)[]; readonly id: string };

const referencesOf = (one: Step): readonly Reference[] => {
  switch (one.kind) {
    case 'message':
      return [
        { path: ['from'], id: one.from },
        { path: ['to'], id: one.to },
      ];
    case 'note':
      return one.over.map((id, index) => ({ path: ['over', index], id }));
  }
};

const isOverOneTwice = (one: Step): boolean => one.kind === 'note' && new Set(one.over).size < one.over.length;

const props = z
  .object({
    title: z.string().min(1).max(80),
    participants: z
      .array(z.object({ id: participantID, label }))
      .min(1)
      .max(UI_LIMITS.participantsPerSequence),
    steps: z.array(step).min(1).max(UI_LIMITS.stepsPerSequence),
  })
  .superRefine(({ participants, steps }, context) => {
    const ids = participants.map(({ id }) => id);
    for (const [index, id] of ids.entries()) {
      if (ids.indexOf(id) < index) context.addIssue({ code: 'custom', path: ['participants', index, 'id'], message: `id "${id}" is used twice` });
    }
    for (const [index, one] of steps.entries()) {
      if (isOverOneTwice(one)) context.addIssue({ code: 'custom', path: ['steps', index, 'over'], message: 'name two different participants' });
      for (const { path, id } of referencesOf(one)) {
        if (!ids.includes(id)) context.addIssue({ code: 'custom', path: ['steps', index, ...path], message: `unknown participant "${id}"` });
      }
    }
  });

const SUMMARY_MESSAGES = 6;

const summarizeMessages = ({ participants, steps }: z.output<typeof props>): string => {
  const labels = new Map(participants.map((participant) => [participant.id, participant.label]));
  const messages = steps.flatMap((one) => (one.kind === 'message' ? [`${labels.get(one.from)} → ${labels.get(one.to)}: ${one.label}`] : []));
  const rest = messages.length - SUMMARY_MESSAGES;
  return [...messages.slice(0, SUMMARY_MESSAGES), ...(rest > 0 ? [`ほか ${rest} 件`] : [])].join('; ');
};

export const sequenceKind = defineUIKind({
  type: 'Sequence',
  props,
  description:
    'Sequence diagram: who sends what to whom, in order from the top. Messages are numbered; from and to are participant ids, and may be the same one. Use a dashed line for a reply. A note sits over one participant or two; use one to mark a loop or a branch.',
  markdownOf: () => '',
  acceptsChildren: false,
  drawnValues: ({ participants, steps }) => (participants.length + steps.length) * VALUES_PER_DIAGRAM_ITEM,
  summarize: (value) => {
    const head = `Sequence「${value.title}」${value.participants.length} 者, ${value.steps.length} 手順`;
    const messages = summarizeMessages(value);
    return messages === '' ? head : `${head}: ${messages}`;
  },
  example: {
    root: 'chart',
    elements: {
      chart: exampleElement(props, 'Sequence', {
        title: '投稿',
        participants: [
          { id: 'bot', label: 'bot' },
          { id: 'worker', label: 'Worker' },
          { id: 'db', label: 'D1' },
        ],
        steps: [
          { kind: 'message', from: 'bot', to: 'worker', label: 'post' },
          { kind: 'message', from: 'worker', to: 'worker', label: '本文を検証' },
          { kind: 'message', from: 'worker', to: 'db', label: 'insert' },
          { kind: 'note', over: ['worker', 'db'], text: '番号は D1 が決める' },
          { kind: 'message', from: 'worker', to: 'bot', label: '201', line: 'dashed' },
        ],
      }),
    },
  },
});

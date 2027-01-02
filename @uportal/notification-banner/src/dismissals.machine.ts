import { assign, setup } from 'xstate';
import type { Notification } from '../../../src/lib/notifications-api';
import { dismissalKey, type DismissalStore } from './dismissals';

export type DismissalsEvent =
    /** The last answer of the API, at every update of the host. */
    | {
          readonly type: 'loaded';
          readonly user: string;
          readonly notifications: readonly Notification[];
      }
    | { readonly type: 'dismiss'; readonly key: string }
    /** The host has rendered what is shown. */
    | { readonly type: 'rendered' }
    /** The host has rendered while it is not in the page, so it doesn't take the focus later. */
    | { readonly type: 'removed' };

interface DismissalsContext {
    readonly store: DismissalStore;
    readonly user: string;
    /** The answer that `shown` comes from. */
    readonly loaded: readonly Notification[] | undefined;
    /** What the person dismissed here, in case the store can't keep it. */
    readonly dismissed: readonly string[];
    /** The notifications that the person has not dismissed. */
    readonly shown: readonly Notification[];
    /** The one dismissed last, for the announcement. */
    readonly last: Notification | undefined;
    /** Where the one dismissed last was, until the focus has moved on from there. Then it is -1. */
    readonly focus: number;
}

/**
 * Leaves out the notifications that the person has dismissed: `empty`, or `showing` while there
 * are others.
 */
export const dismissalsMachine = setup({
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as {
        input: { readonly store: DismissalStore };
        context: DismissalsContext;
        events: DismissalsEvent;
    },
    actions: {
        remember: ({ context }, { key }: { readonly key: string }) => {
            const { store, user } = context;
            store.write(user, [...new Set([...store.read(user), key])]);
        },
        /** The host provides it. */
        focusDismiss: (_args, _params: { readonly index: number }) => undefined,
    },
    guards: {
        isNewAnswer: (
            { context },
            {
                user,
                notifications,
            }: Pick<DismissalsEvent & { type: 'loaded' }, 'user' | 'notifications'>,
        ) => notifications !== context.loaded || user !== context.user,
        isEmpty: ({ context }) => context.shown.length === 0,
    },
}).createMachine({
    id: 'dismissals',
    context: ({ input }) => ({
        store: input.store,
        user: '',
        loaded: undefined,
        dismissed: [],
        shown: [],
        last: undefined,
        focus: -1,
    }),
    initial: 'empty',
    on: {
        loaded: {
            guard: { type: 'isNewAnswer', params: ({ event }) => event },
            target: '.showing',
            actions: assign(({ context, event }) => {
                const samePerson = event.user === context.user;
                const dismissed = [
                    ...new Set([
                        ...context.store.read(event.user),
                        ...(samePerson ? context.dismissed : []),
                    ]),
                ];
                return {
                    user: event.user,
                    loaded: event.notifications,
                    dismissed,
                    last: samePerson ? context.last : undefined,
                    shown: event.notifications.filter(
                        (notification) => !dismissed.includes(dismissalKey(notification)),
                    ),
                };
            }),
        },
        removed: { actions: assign({ focus: -1 }) },
        rendered: {
            guard: ({ context }) => context.focus >= 0,
            actions: [
                {
                    type: 'focusDismiss',
                    params: ({ context }) => ({ index: context.focus }),
                },
                assign({ focus: -1 }),
            ],
        },
    },
    states: {
        empty: {},
        showing: {
            always: { guard: 'isEmpty', target: 'empty' },
            on: {
                dismiss: {
                    actions: [
                        { type: 'remember', params: ({ event }) => event },
                        assign(({ context, event }) => ({
                            dismissed: [...context.dismissed, event.key],
                            focus: context.shown.findIndex(
                                (notification) => dismissalKey(notification) === event.key,
                            ),
                            last: context.shown.find(
                                (notification) => dismissalKey(notification) === event.key,
                            ),
                            shown: context.shown.filter(
                                (notification) => dismissalKey(notification) !== event.key,
                            ),
                        })),
                    ],
                },
            },
        },
    },
});

export type DismissalsMachine = typeof dismissalsMachine;

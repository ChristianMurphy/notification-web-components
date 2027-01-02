import { assign, fromPromise, setup } from 'xstate';
import {
    fetchNotifications,
    sameRequest,
    type FetchedNotifications,
    type Notification,
    type NotificationRequest,
} from '../../../src/lib/notifications-api';
import { reportError } from '../../../src/lib/notifications.machine';

interface ModalContext {
    readonly request: NotificationRequest;
    /** The notifications that the user has not closed or answered; the first one is shown. */
    readonly queue: readonly Notification[];
    /** The notification that the focus last moved to. */
    readonly announced: Notification | undefined;
    /** A click on the backdrop has to begin and end there, unlike one that selects text. */
    readonly pressedBackdrop: boolean;
}

export type NotificationModalEvent =
    /** The host's properties, at every update. */
    | { readonly type: 'request.changed'; readonly request: NotificationRequest }
    /** The user closed the notification. */
    | { readonly type: 'dismiss' }
    /** The user chose one of the notification's actions, which has this address. */
    | { readonly type: 'answer'; readonly address?: string | null | undefined }
    | { readonly type: 'pointer.down' | 'pointer.up' | 'click'; readonly onBackdrop: boolean }
    /**
     * The dialog may not be as it should: the host has rendered or moved in the page, or the
     * browser closed the dialog.
     */
    | { readonly type: 'rendered' };

/** Whether the user has to choose an action, and so can't close the notification. */
export function needsAnswer(notification: Notification | undefined): boolean {
    return (notification?.availableActions?.length ?? 0) > 0;
}

/**
 * Shows the user's notifications one after another: `loading`, `showing` while there are any,
 * then `done`. A failed request also ends in `done`, because the user asked for nothing.
 */
export const notificationModalMachine = setup({
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as {
        input: { readonly request: NotificationRequest };
        context: ModalContext;
        events: NotificationModalEvent;
    },
    actors: {
        fetchNotifications: fromPromise<FetchedNotifications, NotificationRequest>(
            ({ input, signal }) => fetchNotifications(input, signal),
        ),
    },
    actions: {
        report: (_, params: { readonly error: unknown }) => {
            reportError(params.error);
        },
        next: assign({ queue: ({ context }) => context.queue.slice(1) }),
        // The host provides these, which need its dialog
        openDialog: () => undefined,
        closeDialog: () => undefined,
        focusHeading: () => undefined,
        /**
         * Sends the fields in the notification. Not an actor: one that runs when the element moves in
         * the page starts again, and would send them twice.
         */
        sendAnswer: (
            _args,
            _params: { readonly address: string | null | undefined; readonly redirect: boolean },
        ) => undefined,
    },
    guards: {
        isNewRequest: ({ context }, { request }: { readonly request: NotificationRequest }) =>
            !sameRequest(request, context.request),
        isAnnounced: ({ context }) => context.announced === context.queue[0],
        isBackdropClick: ({ context }, { onBackdrop }: { readonly onBackdrop: boolean }) =>
            context.pressedBackdrop && onBackdrop && !needsAnswer(context.queue[0]),
        isEmpty: ({ context }) => context.queue.length === 0,
        canDismiss: ({ context }) => !needsAnswer(context.queue[0]),
        canAnswer: ({ context }) => needsAnswer(context.queue[0]),
    },
}).createMachine({
    id: 'notification-modal',
    context: ({ input }) => ({
        request: input.request,
        queue: [],
        announced: undefined,
        pressedBackdrop: false,
    }),
    initial: 'loading',
    on: {
        rendered: { actions: 'closeDialog' },
        'request.changed': {
            guard: { type: 'isNewRequest', params: ({ event }) => event },
            target: '.loading',
            reenter: true,
            actions: assign({ request: ({ event }) => event.request, queue: [] }),
        },
    },
    states: {
        loading: {
            invoke: {
                src: 'fetchNotifications',
                id: 'fetchNotifications',
                input: ({ context }) => context.request,
                onDone: {
                    target: 'showing',
                    actions: assign({ queue: ({ event }) => event.output.notifications }),
                },
                onError: {
                    target: 'done',
                    actions: { type: 'report', params: ({ event }) => event },
                },
            },
        },
        showing: {
            always: { guard: 'isEmpty', target: 'done' },
            exit: assign({ announced: undefined, pressedBackdrop: false }),
            on: {
                rendered: [
                    { guard: 'isAnnounced', actions: 'openDialog' },
                    {
                        actions: [
                            'openDialog',
                            'focusHeading',
                            assign({ announced: ({ context }) => context.queue[0] }),
                        ],
                    },
                ],
                'pointer.down': {
                    actions: assign({ pressedBackdrop: ({ event }) => event.onBackdrop }),
                },
                'pointer.up': {
                    actions: assign({
                        pressedBackdrop: ({ context, event }) =>
                            context.pressedBackdrop && event.onBackdrop,
                    }),
                },
                click: [
                    {
                        guard: { type: 'isBackdropClick', params: ({ event }) => event },
                        actions: ['next', assign({ pressedBackdrop: false })],
                    },
                    { actions: assign({ pressedBackdrop: false }) },
                ],
                dismiss: { guard: 'canDismiss', actions: 'next' },
                answer: {
                    guard: 'canAnswer',
                    actions: [
                        {
                            type: 'sendAnswer',
                            params: ({ context, event }) => ({
                                address: event.address,
                                redirect: context.queue[0]?.redirect === true,
                            }),
                        },
                        'next',
                    ],
                },
            },
        },
        done: {},
    },
});

export type NotificationModalMachine = typeof notificationModalMachine;

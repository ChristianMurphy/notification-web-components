import { describe, expect, it } from 'vite-plus/test';
import { createActor, fromPromise, waitFor, type Actor } from 'xstate';
import type { Notification, NotificationRequest } from '../../../src/lib/notifications-api';
import {
    needsAnswer,
    notificationModalMachine,
    type NotificationModalMachine,
} from './notification-modal.machine';

const REQUEST: NotificationRequest = {
    notificationApiUrl: '/notifications',
    userInfoApiUrl: '/userinfo',
    debug: false,
    tokenOrigins: '',
};
const NEWS: Notification = { id: 'news' };
const QUESTION: Notification = { id: 'question', availableActions: [{ label: 'Yes' }] };

function start(answer: () => Promise<readonly Notification[]>) {
    const requested: NotificationRequest[] = [];
    const reported: unknown[] = [];
    const actor = createActor(
        notificationModalMachine.provide({
            actors: {
                fetchNotifications: fromPromise(({ input }: { input: NotificationRequest }) => {
                    requested.push(input);
                    return answer().then((notifications) => ({ user: 'pat', notifications }));
                }),
            },
            actions: {
                report: (_, { error }) => {
                    reported.push(error);
                },
            },
        }),
        { input: { request: REQUEST } },
    );
    actor.start();
    const settled = waitFor(actor, (snapshot) => !snapshot.matches('loading'));
    return { actor, requested, reported, settled };
}

describe('notificationModalMachine', () => {
    it('shows the notifications in turn', async () => {
        const { actor, settled } = start(() => Promise.resolve([NEWS, QUESTION]));
        expect((await settled).value).toBe('showing');
        expect(actor.getSnapshot().can({ type: 'answer' })).toBe(false);
        actor.send({ type: 'dismiss' });
        expect(actor.getSnapshot().value).toBe('showing');
        expect(actor.getSnapshot().context.queue).toEqual([QUESTION]);
        actor.send({ type: 'answer' });
        expect(actor.getSnapshot().value).toBe('done');
        expect(actor.getSnapshot().context.queue).toEqual([]);
    });

    it('does not dismiss a notification with actions', async () => {
        const { actor, settled } = start(() => Promise.resolve([QUESTION]));
        await settled;
        expect(actor.getSnapshot().can({ type: 'dismiss' })).toBe(false);
        actor.send({ type: 'dismiss' });
        expect(actor.getSnapshot().context.queue).toEqual([QUESTION]);
    });

    it('is done without notifications', async () => {
        expect((await start(() => Promise.resolve([])).settled).value).toBe('done');
    });

    it('is done after a failure, and reports it', async () => {
        const error = new Error('500');
        const { reported, settled } = start(() => Promise.reject(error));
        expect((await settled).value).toBe('done');
        expect(reported).toEqual([error]);
    });

    it('starts over for another request', async () => {
        const { actor, requested, settled } = start(() => Promise.resolve([NEWS]));
        await settled;
        const request = { ...REQUEST, filter: 'minPriority=3' };
        actor.send({ type: 'request.changed', request });
        expect(actor.getSnapshot().value).toBe('loading');
        expect(actor.getSnapshot().context.queue).toEqual([]);
        expect(requested).toEqual([REQUEST, request]);
    });
});

/** The machine, showing these, with a host that logs what it is told to do. */
async function show(...notifications: readonly Notification[]) {
    const log: string[] = [];
    const actor: Actor<NotificationModalMachine> = createActor(
        notificationModalMachine.provide({
            actors: {
                fetchNotifications: fromPromise(() =>
                    Promise.resolve({ user: 'pat', notifications }),
                ),
            },
            actions: {
                openDialog: () => log.push('open'),
                closeDialog: () => log.push('close'),
                focusHeading: () => log.push('focus'),
                sendAnswer: (_, { address, redirect }) =>
                    log.push(`${redirect ? 'go to' : 'send to'} ${address}`),
            },
        }),
        { input: { request: REQUEST } },
    );
    actor.start();
    await waitFor(actor, (snapshot) => !snapshot.matches('loading'));
    /** What the host was told since the last time. */
    const done = () => log.splice(0);
    return { actor, done };
}

describe('notificationModalMachine with a dialog', () => {
    const LAST: Notification = { id: 'last' };

    it('opens it, and moves the focus to each notification once', async () => {
        const { actor, done } = await show(NEWS, LAST);
        actor.send({ type: 'rendered' });
        expect(done()).toEqual(['open', 'focus']);
        actor.send({ type: 'rendered' });
        expect(done()).toEqual(['open']);
        actor.send({ type: 'dismiss' });
        actor.send({ type: 'rendered' });
        expect(done()).toEqual(['open', 'focus']);
        actor.send({ type: 'dismiss' });
        actor.send({ type: 'rendered' });
        expect(done()).toEqual(['close']);
    });

    it('closes it while it loads for another request, not for the same one', async () => {
        const { actor, done } = await show(NEWS);
        actor.send({ type: 'rendered' });
        done();
        actor.send({ type: 'request.changed', request: { ...REQUEST } });
        expect(actor.getSnapshot().value).toBe('showing');
        actor.send({ type: 'request.changed', request: { ...REQUEST, debug: true } });
        expect(actor.getSnapshot().value).toBe('loading');
        actor.send({ type: 'rendered' });
        expect(done()).toEqual(['close']);
        // The same notification again is announced again
        await waitFor(actor, (snapshot) => snapshot.matches('showing'));
        actor.send({ type: 'rendered' });
        expect(done()).toEqual(['open', 'focus']);
    });

    it.each([
        [[true, true, true], []],
        [[false, true, true], [NEWS]],
        [[true, false, true], [NEWS]],
        [[true, true, false], [NEWS]],
    ])('closes a notification by a click on the backdrop (%j)', async (onBackdrop, left) => {
        const { actor } = await show(NEWS);
        const types = ['pointer.down', 'pointer.up', 'click'] as const;
        types.forEach((type, index) => {
            actor.send({ type, onBackdrop: onBackdrop[index] === true });
        });
        expect(actor.getSnapshot().context.queue).toEqual(left);
        expect(actor.getSnapshot().context.pressedBackdrop).toBe(false);
        // The next click needs a press of its own
        actor.send({ type: 'click', onBackdrop: true });
        expect(actor.getSnapshot().context.queue).toEqual(left);
    });

    it('closes one notification for each press of the backdrop', async () => {
        const { actor } = await show(NEWS, LAST);
        actor.send({ type: 'pointer.down', onBackdrop: true });
        actor.send({ type: 'click', onBackdrop: true });
        actor.send({ type: 'click', onBackdrop: true });
        expect(actor.getSnapshot().context.queue).toEqual([LAST]);
    });

    it('does not close a notification with actions by a click on the backdrop', async () => {
        const { actor } = await show(QUESTION);
        actor.send({ type: 'pointer.down', onBackdrop: true });
        actor.send({ type: 'click', onBackdrop: true });
        expect(actor.getSnapshot().context.queue).toEqual([QUESTION]);
    });

    it('sends an answer once, also when the element moves meanwhile', async () => {
        const { actor, done } = await show(QUESTION, { ...QUESTION, redirect: true });
        actor.send({ type: 'answer', address: '/yes' });
        expect(done()).toEqual(['send to /yes']);
        expect(Object.keys(actor.getSnapshot().children)).toEqual([]);
        actor.send({ type: 'answer', address: '/no' });
        expect(done()).toEqual(['go to /no']);
        actor.send({ type: 'answer', address: '/no' });
        expect(done()).toEqual([]);
    });

    it('needs no dialog for its states', async () => {
        const { actor, settled } = start(() => Promise.resolve([NEWS]));
        actor.send({ type: 'rendered' });
        await settled;
        actor.send({ type: 'rendered' });
        expect(actor.getSnapshot().context.announced).toBe(NEWS);
    });
});

describe('needsAnswer', () => {
    it('is about the actions', () => {
        expect(needsAnswer(QUESTION)).toBe(true);
        expect(needsAnswer({ availableActions: [] })).toBe(false);
        expect(needsAnswer(NEWS)).toBe(false);
        expect(needsAnswer(undefined)).toBe(false);
    });
});

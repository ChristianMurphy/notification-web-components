import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createActor, setup } from 'xstate';
import { supply } from './supply';

const machine = setup({
    actions: { say: (_args, _params: { readonly word: string }) => undefined },
}).createMachine({
    on: { greet: { actions: { type: 'say', params: { word: 'hello' } } } },
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('supply', () => {
    it('runs the function of the element at once, with the parameters', () => {
        const words: string[] = [];
        const actor = createActor(
            supply(machine, {
                say: (_, { word }) => {
                    words.push(word);
                },
            }),
        ).start();
        actor.send({ type: 'greet' });
        expect(words).toEqual(['hello']);
    });

    it('logs an error of the function, and the machine goes on', () => {
        const log = vi.spyOn(console, 'error').mockReturnValue();
        const failure = new Error('no');
        const say = vi.fn().mockImplementationOnce(() => {
            throw failure;
        });
        const actor = createActor(supply(machine, { say })).start();
        actor.send({ type: 'greet' });
        expect(log).toHaveBeenCalledExactlyOnceWith('The action say failed.', failure);
        expect(actor.getSnapshot().status).toBe('active');
        actor.send({ type: 'greet' });
        expect(say).toHaveBeenCalledTimes(2);
    });
});

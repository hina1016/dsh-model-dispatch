import { z } from 'zod';
export const ANSWERED_ROUTE_KEY = 'modelSwitchAnsweredRoute';
/** The answer's route. While it cannot be read, a child's summary must match its lock or a kept route. */
export const ANSWERED_ROUTE_SEAM = 'session/event assistant/message data.message.source';
/** The registry that replays the route from the session log; without it the same strict check applies. */
export const ANSWERED_ROUTE_REGISTRY_SEAM = 'sessionProjections.register';
/** The provider and model an `assistant/message` event records, or undefined when they cannot be read. */
export function answeredRoute(event) {
    const source = event.data?.message?.source;
    const provider = source?.provider, model = source?.model;
    return typeof provider === 'string' && provider !== '' && typeof model === 'string' && model !== '' ? { provider, model } : undefined;
}
/** The plugin's own fold of every `assistant/message` source, mirroring the host's answered route. */
export const answeredRouteDefinition = {
    key: ANSWERED_ROUTE_KEY,
    stateVersion: 1,
    stateSchema: z.union([z.object({ provider: z.string(), model: z.string() }).strict(), z.literal(false)]).nullable(),
    init: () => null,
    apply(state, event) {
        if (event.type !== 'assistant/message')
            return state;
        const route = answeredRoute(event);
        // An unreadable latest answer must not leave an earlier route standing.
        if (route === undefined)
            return false;
        return state && state.provider === route.provider && state.model === route.model ? state : route;
    },
};
/** Each session's answered route while the projection is registered. */
export class AnsweredRoutes {
    reader;
    /** Register whenever the host provides `sessionProjections`; its loss leaves no reader. */
    install(ctx, seams) {
        ctx.inject(['sessionProjections'], scope => {
            const registry = scope.sessionProjections;
            if (typeof registry.register !== 'function') {
                seams.observe('model-lock', ANSWERED_ROUTE_REGISTRY_SEAM, false);
                return;
            }
            let active = true;
            let reader;
            scope.effect(() => () => {
                active = false;
                if (this.reader === reader)
                    this.reader = undefined;
            }, 'model-switch: answered route');
            Promise.resolve(registry.register(answeredRouteDefinition)).then(handle => {
                if (!active)
                    return;
                this.reader = reader = session => handle.stateOf(session);
                seams.observe('model-lock', ANSWERED_ROUTE_REGISTRY_SEAM, true);
            }, cause => {
                scope.logger?.warn('Model switch: cannot register the answered-route projection', cause);
                seams.observe('model-lock', ANSWERED_ROUTE_REGISTRY_SEAM, false);
            });
        });
    }
    /** The session's answered route, or undefined while the projection cannot be read. */
    of(session) {
        let state;
        try {
            state = this.reader?.(session);
        }
        catch {
            return undefined;
        }
        if (state === null || state === false)
            return state;
        const route = state;
        return typeof route?.provider === 'string' && typeof route.model === 'string' ? { provider: route.provider, model: route.model } : undefined;
    }
}

# Conventions for Notification Web Components

The components are written like uPortal's own, which its
[ADR 0013](https://github.com/uPortal-Project/uPortal/tree/master/docs/developer/adr) describes: Lit
elements in TypeScript, with their states in XState machines.

## Folder Structure

-   _@uportal_ holds the components. Each folder is an npm package; its source is in _src_, and _dist_
    holds what is published
-   _src_ holds what the components share: the API client, the machine that loads notifications, the
    popup, the adapter between Lit and XState, and the helpers for tests
-   _e2e_ holds the Playwright specs, which test the built scripts in a page
-   _demo_ is a page with all components and sample notifications
-   _docs_ holds the documentation

## Differences from uPortal's own components

-   Each component is built into one file with everything it needs and no import or export. It works
    as the classic script of a portlet definition (`<script defer>`), which can't load a chunk that
    components share, and as a module
-   They have their own small stylesheets and don't use Bootstrap, because each script would carry a
    copy, and because they keep the look they had
-   Their texts are in English only, as before, except those of the banner's dismiss button. uPortal's components read theirs from the portal's
    message API, which has no keys for these

## State

What a component remembers and what it does to the page are in its XState machines. The element has
no mutable fields of its own, except the store of the banner's dismissals, which tests replace.

-   **Input.** `willUpdate()` sends the properties to the machine at every update. A guard ignores
    what didn't change. The element doesn't compare anything
-   **Rendering.** `render()` reads the snapshot and the properties. From outside it reads only the time,
    for a due date, and the language and the base address of the page
-   **Events.** Handlers send events. They only decide what needs the event itself, such as
    `preventDefault()`, the item that a key leads to, or whether the focus has left
-   **After rendering.** What needs the rendered page, such as moving the focus or opening a dialog,
    waits for the event `rendered`, which `updated()` sends
-   **Effects.** The machine names them as actions. Those that need the element's own nodes are
    provided by the element with `machine.provide()`, and a test of the machine provides others
-   **Listeners and timers.** They are `fromCallback` actors, which the state that needs them
    invokes, so they end with that state

Some things to know:

-   When an element moves in the page, `ActorController` restores its actors, and a promise that was
    not settled starts again. So a request that must not be sent twice is an action, not a
    `fromPromise` actor. Timers of `after` don't start again, those of a `fromCallback` actor do
-   A handler of `rendered` changes the context only when something is pending. Otherwise the element
    would render forever
-   Some things stay outside a machine. The directive for a body keeps its nodes, because the user may
    have typed into them. The place of a panel is in its style. All components on a page share the list
    of wrong `token-origins` that were logged

## Code Style

`npm run check` checks the formatting, lint rules and types. `npm run fix` corrects what it can.
Styles use logical properties (`margin-inline-start`), so that the components mirror on a
right-to-left page.

## Commit Message Style

This project follows the [conventional commit standard](https://conventionalcommits.org/).

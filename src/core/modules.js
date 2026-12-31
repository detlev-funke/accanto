// Parts of the app that can be switched off, for each profile. Off only hides what belongs to it: nothing is deleted, and what others send still arrives.
/** id → is it on unless chosen otherwise? */
export const MODULES = { meet: true, interests: true, play: true, style: true, status: true, presence: true, tags: true, todos: true, polls: false, tasks: false, pins: false, bridges: false, months: true, later: true, diary: true, health: true, place: true, format: false };
export const cleanModules = x => Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {}).filter(([id, on]) => Object.hasOwn(MODULES, id) && typeof on === 'boolean'));
export const uses = (chosen, id) => chosen?.[id] ?? MODULES[id];

// A counter per name that goes up whenever the data behind a cache changes in this process (model hooks call bump()).
// Kept free of imports so a model can use it without an import cycle.
const epochs = new Map();
export const epoch = (name) => epochs.get(name) || 0;
export const bump = (name) => { epochs.set(name, epoch(name) + 1); };

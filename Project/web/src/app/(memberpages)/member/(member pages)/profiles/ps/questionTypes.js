// Issue #149: the super admin console saves some question types under other names ("select-single",
// "select-multiple", "open end single line"...). Those questions have options, but the profile and survey forms did
// not know them as option questions, so they showed no answers to pick. Both forms read the type through typeOf().
const TYPE_ALIASES = {
  "select-single": "select",
  "single-select": "select",
  dropdown: "select",
  "select-multiple": "multiselect",
  "multi-select": "multiselect",
  "open end single line": "text",
  "open end multiline": "textarea",
};
export const typeOf = (t) => {
  const x = String(t ?? "").trim().toLowerCase();
  return TYPE_ALIASES[x] || x;
};

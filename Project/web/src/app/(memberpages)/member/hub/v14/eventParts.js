// Where the hub keeps its parts, for the special-day engine (../events/runtime/skin.js). The engine dresses these for
// the day and takes everything off again; a new event needs no change here. A new kind of card or button does.
export const PARTS = {
  header: ".hh",
  side: ".hn",
  logos: ".hh-logo",
  // the Ctrl K search and the newsletter window open from inside the top bar
  pops: ".hh-menu, .hh-jump kbd, .hh .hj, .hh .hh-modal, .hn-pay",
  row: ".hn-group li",
  on: ".hn-link.is-on",
  tile: ".hn-ic, .hh-icon:not(.hh-langbtn, .hh-avatar-btn)",
  icons: ".st-ic, .qs-tip-ic, .so-vis-ic, .cx-topic-ic, .hp-rail-ic",
  cards: ".h7, .k-card, .st-card, .rv-history, .rv-split, .pf-acc, .pf-ach, .c7-move, .m-ach, .qs-col, .shx-wrap, .sf-card, .hp-guide, .hp-faq",
  edges: ".eg-card, .eg-item, .eg-bal-i, .m8, .rw-level, .rw-miles, .c7-mini, .cx-inbox, .cx-pane, .hp-rail",
  heroes: ":is(.h8, .h10x):is(.seg-professional, .seg-teen), .smr-hero",
  bright: ":is(.h8, .h10x).seg-consumer",
  titles: ".h7-title, .sec-h, .sx-h, .pf-h, .k-title, .m8-title",
  primary: ".h-btn-primary, .hn-new",
  ghost: ".hub-main .h-btn-ghost, .hub-main .h-btn-soft",
  inputs: ".hub-main input:not([type=checkbox], [type=radio], [type=range]), .hub-main select, .hub-main textarea, .tc-search, .cx-search, .hp-search",
  heads: ".hub-main thead th",
  rules: ".hub-main hr",
  tips: ".h-tip",
  empty: ".hub-main .shx-empty, .hub-main .h-empty",
  loading: ".h-skel",
  bars: ".h-meter-fill, .c7-move-bar > i, .h8-bar > i",
  main: ".hub-main",
  tokens: {
    ink: ["--text", "--ink", "--nav-text", "--hdr-ink"],
    mute: ["--muted", "--faint", "--nav-muted", "--hdr-muted"],
    face: ["--card", "--card-2", "--surface", "--hdr-chip"],
    line: ["--border", "--border-2", "--card-border", "--hdr-line"],
  },
};

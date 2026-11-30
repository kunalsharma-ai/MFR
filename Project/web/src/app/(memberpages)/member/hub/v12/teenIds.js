// Round 12 (Kunal, 30 Nov 2026): every Teen profile and survey card has its own identity.
// Design only: a palette (c1 main, c2 accent, c3 glow), 3D art from public/hub/3d, two orbiting objects, an icon from
// icons.jsx, a short tag and a one-line explanation (strings v12.t.<id>.tag / .line). Nothing here changes data.
// Keyed by the card's topic key `k` (topics.js): teen profiles have their own keys (tp*), surveys use the teen topics.
// Teens never see money art (no coins, notes or piggy banks): they earn XP.
export const TEEN_IDS = {
  basic: { c1: "#7c3aed", c2: "#ff3dce", c3: "#c4b5fd", art: "basic", sats: ["id", "sparkle"], ic: "user" },
  education: { c1: "#2563eb", c2: "#a3e635", c3: "#93c5fd", art: "school", sats: ["book", "pencil"], ic: "cap" },
  tpHousehold: { c1: "#ea580c", c2: "#fde047", c3: "#fdba74", art: "house2", sats: ["sofa", "plant"], ic: "home" },
  tpFamily: { c1: "#e11d48", c2: "#fb923c", c3: "#fda4af", art: "family", sats: ["sparkle_heart", "heart"], ic: "heart" },
  tpDevices: { c1: "#0891b2", c2: "#818cf8", c3: "#67e8f9", art: "electronics", sats: ["battery", "keyboard"], ic: "device" },
  tpInternet: { c1: "#0284c7", c2: "#34d399", c3: "#7dd3fc", art: "globe", sats: ["wifi", "satellite"], ic: "globe2" },
  tpSocial: { c1: "#db2777", c2: "#8b5cf6", c3: "#f9a8d4", art: "sms", sats: ["thumbsup", "video"], ic: "camera" },
  tpGaming: { c1: "#6d28d9", c2: "#22d3ee", c3: "#a78bfa", art: "console", sats: ["joystick", "dice"], ic: "gamepad" },
  tpEntertainment: { c1: "#be123c", c2: "#facc15", c3: "#fda4af", art: "popcorn", sats: ["tv", "ticket"], ic: "film" },
  tpMusic: { c1: "#c026d3", c2: "#22d3ee", c3: "#f0abfc", art: "music", sats: ["guitar", "speaker"], ic: "music" },
  tpSports: { c1: "#15803d", c2: "#facc15", c3: "#86efac", art: "football", sats: ["basketball", "trophy"], ic: "ball" },
  tpHobbies: { c1: "#9333ea", c2: "#fb7185", c3: "#d8b4fe", art: "paint", sats: ["art", "puzzle"], ic: "palette" },
  tpFood: { c1: "#f97316", c2: "#ef4444", c3: "#fed7aa", art: "pizza", sats: ["fries", "soda"], ic: "food" },
  tpFashion: { c1: "#a21caf", c2: "#f472b6", c3: "#f5d0fe", art: "shirt", sats: ["shoe", "glasses"], ic: "shirt" },
  tpCare: { c1: "#0d9488", c2: "#f9a8d4", c3: "#99f6e4", art: "soap", sats: ["toothbrush", "bubbles"], ic: "sparkles" },
  tpShopping: { c1: "#e11d74", c2: "#f59e0b", c3: "#fbcfe8", art: "shoppingbag", sats: ["tag", "cart"], ic: "bag" },
  tpMoney: { c1: "#0f766e", c2: "#a3e635", c3: "#5eead4", art: "gem", sats: ["crystal", "target"], ic: "diamond" },
  tpTech: { c1: "#4f46e5", c2: "#2dd4bf", c3: "#a5b4fc", art: "vr", sats: ["android", "rocket"], ic: "chip" },
  tpCareers: { c1: "#1d4ed8", c2: "#f59e0b", c3: "#bfdbfe", art: "graduation", sats: ["briefcase2", "bulb"], ic: "rocket" },
  tpEnvironment: { c1: "#16a34a", c2: "#38bdf8", c3: "#bbf7d0", art: "seedling", sats: ["recycle", "leaf"], ic: "globe" },
  tpTravel: { c1: "#0369a1", c2: "#fb923c", c3: "#bae6fd", art: "airplane_dep", sats: ["passport", "map"], ic: "plane" },
  tpReading: { c1: "#b45309", c2: "#a78bfa", c3: "#fde68a", art: "book", sats: ["scroll", "handwrite"], ic: "book" },
  tpResearch: { c1: "#5b21b6", c2: "#f59e0b", c3: "#ddd6fe", art: "mag", sats: ["clipboard", "medal"], ic: "flask" },
  // surveys, by the teen topic read from the survey's name (topics.js SURVEY_TOPICS.teen)
  tGaming: { c1: "#7c3aed", c2: "#22d3ee", c3: "#c4b5fd", art: "console", sats: ["joystick", "dice"], ic: "gamepad" },
  tMusic: { c1: "#db2777", c2: "#f59e0b", c3: "#fbcfe8", art: "music", sats: ["guitar", "mic"], ic: "music" },
  tSchool: { c1: "#2563eb", c2: "#a3e635", c3: "#bfdbfe", art: "school", sats: ["book", "pencil"], ic: "cap" },
  tSocial: { c1: "#f43f5e", c2: "#8b5cf6", c3: "#fecdd3", art: "sms", sats: ["video", "thumbsup"], ic: "camera" },
  tSport: { c1: "#16a34a", c2: "#facc15", c3: "#bbf7d0", art: "football", sats: ["basketball", "trophy"], ic: "ball" },
  tStyle: { c1: "#c026d3", c2: "#fb7185", c3: "#f5d0fe", art: "shirt", sats: ["shoe", "glasses"], ic: "shirt" },
  tTech: { c1: "#0891b2", c2: "#a78bfa", c3: "#a5f3fc", art: "vr", sats: ["android", "rocket"], ic: "phone" },
  tFood: { c1: "#ea580c", c2: "#facc15", c3: "#fed7aa", art: "pizza", sats: ["fries", "soda"], ic: "food" },
  tGeneral: { c1: "#6d28d9", c2: "#a3e635", c3: "#ddd6fe", art: "star", sats: ["lightning", "sparkles"], ic: "bolt" },
};
// any other key (a profile the bank adds later): the general look, still with the card's own colours from topics.js
export const teenIdOf = (k, kind) => TEEN_IDS[k] || (kind === "survey" ? TEEN_IDS.tGeneral : null);

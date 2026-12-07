// The starting quality score of each brand, kept in memory so the User model can use it without a database read
// (filled by utils/qualitySettings.js when the settings are read or changed). Unknown brand = null = model default.
const start = new Map();
export const setStartScore = (origin, n) => start.set(String(origin || "").toLowerCase(), n);
export const startScoreFor = (origin) => start.get(String(origin || "").toLowerCase()) ?? null;

// Ads switched off (the default build). vite.config.js points `mfr-ads` here unless the build runs with VITE_ADS=on,
// so every ad space renders nothing and no ad code, CSS or request ships. See src/ads/config.js.
export const AdSlot = () => null;
export const AdAnchor = () => null;
export const AdInfeedCard = () => null;
export const adInfeedPositions = () => [];
export const ADS_ON = false;

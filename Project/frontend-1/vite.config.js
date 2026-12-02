import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Ad spaces ship only in a build made with VITE_ADS=on (live campaigns + Frequent Research products) or VITE_ADS=demo
// (also the made-up DEMO advertisers, for showcase builds only). Otherwise `mfr-ads` is a stub that renders nothing,
// so the production site carries no ad code or CSS at all. See src/ads/config.js.
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const adsOn = env.VITE_ADS === 'on' || env.VITE_ADS === 'demo';
  return {
  resolve: {
    alias: { 'mfr-ads': fileURLToPath(new URL(adsOn ? './src/ads/AdSlot.jsx' : './src/ads/off.jsx', import.meta.url)) },
  },
  plugins: [
    react(),
    VitePWA({
      // Inline registration: no extra /registerSW.js request (it was served no-cache and flagged by cache audits).
      // It still waits for the load event, so it never blocks the first paint.
      injectRegister: 'inline',
      registerType: 'autoUpdate',
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // public/ is shared with the member app (Project/web links its public folder here). Its member-only files are
        // served by the member app under /member, so this site's service worker must not precache them.
        globIgnores: ['**/node_modules/**', 'member/**', 'member-sw.js', 'hub/**'],
        navigateFallbackDenylist: [
          /^\/member/, 
          /^\/otel/,
          /^\/static\/sdk.js/,
          /^\/sitemap.xml/,
          /^\/robots.txt/,
          /^\/llms.txt/,
          /^\/admin/,
          /^\/api/,
          /^\/_next/,
          /^\/auth/,
          /^\/survey/,
          /^\/storage/,
          /^\/email/,
          /^\/captcha/,
        ],
      },
    }),
  ],

  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts:true
  },

  build: {
    target: 'es2019',
    cssCodeSplit: true,
    sourcemap: !!process.env.SOURCEMAP,
    chunkSizeWarningLimit: 700,
  },

  ssr: {
    noExternal: ['react-router-dom', 'react-router'],
  },
};
});

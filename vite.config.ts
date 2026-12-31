import { copyFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The head of index.html is written before any JavaScript runs, so the app name,
// the description and the home-screen title have to be baked in at build time.
// They come from the same edition switch the app itself uses.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const edition =
    env.VITE_APP_EDITION === 'gift' ? 'gift' : env.VITE_APP_EDITION === 'betterhome' ? 'betterhome' : 'personal';

  const brand =
    edition === 'betterhome'
      ? {
          title: env.VITE_BRAND_TITLE || 'Better Home',
          short: env.VITE_BRAND_TITLE || 'Better Home',
          description:
            env.VITE_BRAND_DESCRIPTION || 'حصر الكميات وإدارة المخازن لمشروع Midtown East — Better Home',
          manifest: 'betterhome/manifest.webmanifest',
          icon: 'betterhome/favicon-64.png',
          apple: 'betterhome/apple-touch-icon.png',
        }
      : edition === 'gift'
        ? {
            title: 'حصر شامل - هدية',
            short: 'حصر شامل',
            description: 'برنامج الحصر الشامل - حصر كميات الحفر والإحلال والحديد والخرسانة والكهرباء والسباكة والتشطيبات',
            manifest: 'manifest.webmanifest',
            icon: 'icons/favicon-64.png',
            apple: 'icons/apple-touch-icon.png',
          }
        : {
            title: 'برنامج الحصر الشامل',
            short: 'حصر شامل',
            description: 'برنامج الحصر الشامل - حصر كميات الحفر والإحلال والحديد والخرسانة والكهرباء والسباكة والتشطيبات',
            manifest: 'manifest.webmanifest',
            icon: 'icons/favicon-64.png',
            apple: 'icons/apple-touch-icon.png',
          };

  return {
    plugins: [
      react(),
      {
        name: 'brand-html-head',
        transformIndexHtml(html: string) {
          return html
            .replace(/<title>[^<]*<\/title>/, `<title>${brand.title}</title>`)
            .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${brand.description}" />`)
            .replace(
              /<meta name="apple-mobile-web-app-title" content="[^"]*" \/>/,
              `<meta name="apple-mobile-web-app-title" content="${brand.short}" />`,
            )
            .replace(/<link rel="manifest" href="[^"]*" \/>/, `<link rel="manifest" href="${brand.manifest}" />`)
            .replace(/href="icons\/favicon-64\.png"/, `href="${brand.icon}"`)
            .replace(/href="icons\/apple-touch-icon\.png"/, `href="${brand.apple}"`);
        },
      },
      {
        // Each site hands out its own iPhone profile at /install.mobileconfig.
        // Both files live in public/ because the two deployments share one tree,
        // so the edition decides which one is copied to the built site.
        name: 'install-profile',
        closeBundle() {
          const source =
            edition === 'betterhome'
              ? 'public/betterhome-install.mobileconfig'
              : 'public/hasr-install.mobileconfig';
          copyFileSync(source, 'dist/install.mobileconfig');
        },
      },
    ],
    build: {
      outDir: 'dist',
      sourcemap: false,
      chunkSizeWarningLimit: 1600,
      rollupOptions: {
        output: {
          // React and the Supabase client change far less often than the app, so
          // they get their own long-lived files and download in parallel.
          manualChunks(id: string) {
            if (id.includes('node_modules/@supabase')) return 'supabase';
            if (id.includes('node_modules/react')) return 'react';
            return undefined;
          },
        },
      },
    },
  };
});

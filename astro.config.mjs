// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';

// https://docs.astro.build/en/reference/configuration-reference/
export default defineConfig({
  // Vite minifies TypeScript, but leaves the text inside shader strings
  // unchanged. Compact only plain GLSL literals with no nested directives.
  vite: {
    plugins: [{
      name: 'compact-webgl-shaders',
      apply: 'build',
      enforce: 'pre',
      transform(source, id) {
        if (!/\/(board3d|scene3d)\.ts$/.test(id)) return;
        return source.replace(/(\x60#version 300 es\n)([^\x60#$]+)\x60/g,
          (_, version, body) => version + body.replace(/\/\/[^\n]*/g, '')
            .replace(/\s+/g, ' ').replace(/\s*([=<>*,;?:(){}\[\]\/])\s*/g, '$1') + '\x60');
      },
    }],
  },
  site: 'https://minpark830.github.io',
  trailingSlash: 'always',
  // Astro 7 defaults to JSX-style whitespace; the prose here is written for
  // HTML whitespace rules, so keep the v6 behavior.
  compressHTML: true,
  prefetch: { prefetchAll: false, defaultStrategy: 'hover' },
  integrations: [mdx(), sitemap({ filter: (page) => !page.includes('/404') })],
  markdown: { shikiConfig: { theme: 'css-variables' } },
});

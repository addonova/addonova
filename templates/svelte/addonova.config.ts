import { defineConfig } from 'addonova';
import { compile } from 'svelte/compiler';

export default defineConfig({
  browsers: ['chrome'],
  browserApi: 'bundle',
  loader: { '.svelte': 'js' },
  plugins: [
    {
      name: 'svelte',
      transform(code, id) {
        if (!id.endsWith('.svelte')) {
          return null;
        }

        return compile(code, { filename: id, generate: 'client' }).js.code;
      },
    },
  ],
  manifest: {
    name: '__MSG_app_name__',
    version: '1.0.0',
    description: '__MSG_app_description__',
    default_locale: 'en',
    permissions: ['storage'],
    action: {
      default_title: '__MSG_app_name__',
      default_icon: 'icons/logo.svg',
    },
    icons: 'icons/logo.svg',
  },
});

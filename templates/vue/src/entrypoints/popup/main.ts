import { storage } from '@addonova/browser';
import { createApp, h, ref } from 'vue';

const App = {
  setup() {
    const count = ref(0);
    const busy = ref(false);
    const feedback = ref('Click the button to save a ping.');

    const increment = async (): Promise<void> => {
      busy.value = true;

      try {
        const values = await storage.local.get('pings');
        const next = Number(values.pings ?? 0) + 1;

        await storage.local.set({ pings: next });
        count.value = next;
        feedback.value = `Ping ${next} saved to local storage.`;
      } catch {
        feedback.value = 'Unable to save ping. Try again.';
      } finally {
        busy.value = false;
      }
    };

    return () =>
      h('main', { class: 'popup' }, [
        h('div', { class: 'logos' }, [
          h('img', {
            class: 'logo',
            src: './icons/logo.svg',
            alt: 'Addonova logo',
          }),
          h('img', {
            class: 'logo',
            src: './icons/vue.svg',
            alt: 'Vue logo',
          }),
        ]),
        h('h1', 'Addonova + Vue'),
        h('p', '__PROJECT_TITLE__ is ready.'),
        h(
          'button',
          {
            type: 'button',
            disabled: busy.value,
            onClick: () => void increment(),
          },
          `Pings: ${count.value}`,
        ),
        h('p', { role: 'status' }, feedback.value),
      ]);
  },
};

createApp(App).mount('#app');

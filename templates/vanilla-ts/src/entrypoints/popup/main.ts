import { storage } from '@addonova/browser';

const app = document.querySelector<HTMLDivElement>('#app');

if (app !== null) {
  app.innerHTML = `
    <main class="popup">
      <div class="logos">
        <img class="logo" src="./icons/logo.svg" alt="Addonova logo" />
        <img class="logo" src="./icons/typescript.svg" alt="TypeScript logo" />
      </div>
      <h1>Addonova + TypeScript</h1>
      <p>__PROJECT_TITLE__ is ready.</p>
      <button id="ping" type="button">Pings: <span id="ping-count">0</span></button>
      <p id="feedback" role="status">Click the button to save a ping.</p>
    </main>
  `;

  const button = app.querySelector<HTMLButtonElement>('#ping');
  const count = app.querySelector<HTMLElement>('#ping-count');
  const feedback = app.querySelector<HTMLElement>('#feedback');

  if (button !== null && count !== null && feedback !== null) {
    button.addEventListener('click', async (): Promise<void> => {
      button.disabled = true;

      try {
        const values = await storage.local.get('pings');
        const pings = Number(values.pings ?? 0) + 1;

        await storage.local.set({ pings });
        count.textContent = String(pings);
        feedback.textContent = `Ping ${pings} saved to local storage.`;
      } catch {
        feedback.textContent = 'Unable to save ping. Try again.';
      } finally {
        button.disabled = false;
      }
    });
  }
}

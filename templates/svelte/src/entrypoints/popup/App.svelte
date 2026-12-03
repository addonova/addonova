<script lang="ts">
  import { storage } from '@addonova/browser';

  let count = $state(0);
  let busy = $state(false);
  let feedback = $state('Click the button to save a ping.');

  async function increment(): Promise<void> {
    busy = true;

    try {
      const values = await storage.local.get('pings');
      const next = Number(values.pings ?? 0) + 1;

      await storage.local.set({ pings: next });
      count = next;
      feedback = `Ping ${next} saved to local storage.`;
    } catch {
      feedback = 'Unable to save ping. Try again.';
    } finally {
      busy = false;
    }
  }
</script>

<main class="popup">
  <div class="logos">
    <img class="logo" src="./icons/logo.svg" alt="Addonova logo" />
    <img class="logo" src="./icons/svelte.svg" alt="Svelte logo" />
  </div>
  <h1>Addonova + Svelte</h1>
  <p>__PROJECT_TITLE__ is ready.</p>
  <button type="button" disabled={busy} onclick={() => void increment()}>
    Pings: {count}
  </button>
  <p role="status">{feedback}</p>
</main>

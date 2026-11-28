import React, { useState } from 'react';

import { storage } from '@addonova/browser';

export default function App(): React.JSX.Element {
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('Click the button to save a ping.');

  const increment = async (): Promise<void> => {
    setBusy(true);

    try {
      const values = await storage.local.get('pings');
      const next = Number(values.pings ?? 0) + 1;

      await storage.local.set({ pings: next });
      setCount(next);
      setFeedback(`Ping ${next} saved to local storage.`);
    } catch {
      setFeedback('Unable to save ping. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="popup">
      <div className="logos">
        <img className="logo" src="./icons/logo.svg" alt="Addonova logo" />
        <img className="logo" src="./icons/react.svg" alt="React logo" />
      </div>
      <h1>Addonova + React</h1>
      <p>__PROJECT_TITLE__ is ready.</p>
      <button type="button" disabled={busy} onClick={() => void increment()}>
        Pings: {count}
      </button>
      <p role="status">{feedback}</p>
    </main>
  );
}

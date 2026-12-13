import { useState } from "react";

export const timeLabels = {
  clock: "Clock",
  totals: "Runtime and paused time",
  countdown: "Song countdown",
};

const key = "sing-along-time-display";

function readDisplay(): string[] {
  const defaults = Object.keys(timeLabels);
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Array.isArray(saved))
      return defaults.filter((item) => saved.includes(item));
  } catch {
    // Storage may be unavailable in private browsing.
  }
  return defaults;
}

export function useTimeDisplay() {
  const [visible, setVisible] = useState(readDisplay);

  function update(items: string | string[]) {
    if (!Array.isArray(items)) return;
    setVisible(items);
    try {
      localStorage.setItem(key, JSON.stringify(items));
    } catch {
      // Keep the selection for the current view.
    }
  }

  return { visible, update };
}

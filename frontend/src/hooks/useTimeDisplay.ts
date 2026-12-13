import { useState } from "react";

const key = "sing-along-hide-session-totals";

export function useTimeDisplay() {
  const [showTotals, setShowTotals] = useState(() => {
    try {
      return localStorage.getItem(key) !== "true";
    } catch {
      return true;
    }
  });

  function toggleTotals() {
    setShowTotals(!showTotals);
    try {
      localStorage.setItem(key, String(showTotals));
    } catch {
      // Keep the selection for the current view when storage is unavailable.
    }
  }

  return { showTotals, toggleTotals };
}

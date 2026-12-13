import axios from "axios";
import { useEffect } from "react";

export function useAttendance(key?: string) {
  useEffect(() => {
    if (!key) return;
    let interval: ReturnType<typeof setInterval>;
    function ping(start = false) {
      axios.post("/api/attendance/" + key + "/", { start }).catch(() => {
        /* Offline gaps aren't credited. */
      });
    }
    function update() {
      clearInterval(interval);
      if (document.visibilityState === "visible") {
        ping(true);
        interval = setInterval(() => ping(), 15000);
      }
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
    };
  }, [key]);
}

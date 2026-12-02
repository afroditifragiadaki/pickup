import { shouldFire } from "./guard.js";
import { hmInZone, ymdInZone } from "./time.js";

export function startSchedule(cfg, place) {
  if (!cfg.callAt) return;
  if (!/^\d{2}:\d{2}$/.test(cfg.callAt)) {
    console.error("CALL_AT must be HH:MM. The schedule is off.");
    return;
  }
  let lastKey = "";
  const timer = setInterval(() => {
    const now = new Date();
    const today = ymdInZone(now, cfg.timeZone);
    const clock = hmInZone(now, cfg.timeZone);
    if (!shouldFire(clock, cfg.callAt, lastKey, today)) return;
    lastKey = today;
    place().catch((error) => console.error(error.message));
  }, 20_000);
  timer.unref?.();
}

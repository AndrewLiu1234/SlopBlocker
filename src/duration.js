// Turns the popup's H/M/S boxes into milliseconds, and milliseconds into "H:MM:SS".

function toWhole(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Blank, negative or non-numeric fields count as 0. Returns milliseconds. */
export function parseDuration({ hours, minutes, seconds } = {}) {
  return ((toWhole(hours) * 60 + toWhole(minutes)) * 60 + toWhole(seconds)) * 1000;
}

/** 3723000 -> "1:02:03". Rounds up to whole seconds; never negative. */
export function formatRemaining(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

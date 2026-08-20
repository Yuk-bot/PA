import { useState, useEffect } from 'react';

function computeMix(hourFloat) {
  if (hourFloat >= 7 && hourFloat <= 17) return { dayOpacity: 1, nightOpacity: 0 };
  if (hourFloat >= 20 || hourFloat <= 5) return { dayOpacity: 0, nightOpacity: 1 };
  if (hourFloat > 17 && hourFloat < 20) {
    const t = (hourFloat - 17) / 3;
    return { dayOpacity: +(1 - t).toFixed(3), nightOpacity: +t.toFixed(3) };
  }
  // dawn 05:00 – 07:00
  const t = (hourFloat - 5) / 2;
  return { dayOpacity: +t.toFixed(3), nightOpacity: +(1 - t).toFixed(3) };
}

function getState() {
  const now = new Date();
  const hourFloat = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  const mix = computeMix(hourFloat);
  const mode = mix.dayOpacity >= 0.5 ? 'DAY · CIRCUIT' : 'NIGHT · NETWORK';
  return { ...mix, mode, hourFloat };
}

export function useDayNightCycle() {
  const [state, setState] = useState(getState);

  useEffect(() => {
    const id = setInterval(() => setState(getState()), 1000);
    return () => clearInterval(id);
  }, []);

  return state;
}

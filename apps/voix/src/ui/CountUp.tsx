// Un nombre qui grimpe jusqu'à sa valeur : le total de la personne, à la fin d'une série.

import { useEffect, useState } from 'react';

const STEPS = 18;

export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(() => (value > 9 ? 0 : value));
  useEffect(() => {
    if (value <= 9) return setShown(value);
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      // Vite au début, doucement à la fin.
      setShown(Math.round(value * (1 - (1 - step / STEPS) ** 3)));
      if (step >= STEPS) clearInterval(timer);
    }, 40);
    return () => clearInterval(timer);
  }, [value]);
  return <>{shown}</>;
}

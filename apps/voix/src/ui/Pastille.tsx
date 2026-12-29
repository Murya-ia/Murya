import { Icon, type IconName } from './icons';

/** La pastille ronde au bout d'un grand bouton : le symbole dit ce qui va se passer. */
export function Pastille({ icone = 'suivant' }: { icone?: IconName }) {
  return (
    <span className="pastille">
      <Icon name={icone} size={22} />
    </span>
  );
}

/** Un symbole dans un carré doux, au début d'une ligne ou d'une carte. */
export function Tuile({ icone, orange = false }: { icone: IconName; orange?: boolean }) {
  return (
    <span className={`tuile${orange ? ' orange' : ''}`}>
      <Icon name={icone} size={26} />
    </span>
  );
}

import { Icon, type IconName } from './icons';

/**
 * Une question à un seul choix : de grandes tuiles faciles à toucher, ou (`pilules`) de petits
 * boutons ronds côte à côte.
 */
export function Choix<V extends string>({
  name,
  title,
  options,
  value,
  onChange,
  pilules = false,
  manque = false,
}: {
  name: string;
  title: string;
  options: { value: V; label: string; icon?: IconName }[];
  /** Vide : rien n'est encore choisi. */
  value: V | '';
  onChange: (value: V) => void;
  pilules?: boolean;
  /** La réponse manque : la question se colore. */
  manque?: boolean;
}) {
  return (
    <fieldset className={`choix-boutons${pilules ? ' pilules' : ''}${manque ? ' manque' : ''}`}>
      <legend>{title}</legend>
      <div className="choix-liste">
        {options.map((option) => (
          <label key={option.value} className={value === option.value ? 'choisi' : ''}>
            <input
              type="radio"
              name={name}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            {option.icon && <Icon name={option.icon} size={26} />}
            {option.label}
            <span className="coche">
              <Icon name="valider" size={16} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

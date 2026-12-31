export interface Option<T extends string> {
  id: T;
  label: string;
}

/** A row of buttons of which one is on. */
export function Choice<T extends string>(props: {
  label: string;
  options: readonly Option<T>[];
  value: T;
  onPick: (id: T) => void;
}) {
  return (
    <div className="choice">
      <span className="muted">{props.label}</span>
      <div>
        {props.options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={option.id === props.value}
            onClick={() => props.onPick(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

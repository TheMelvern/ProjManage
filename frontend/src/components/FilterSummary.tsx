import { Icon } from './Icon';
import { useRef } from 'react';
import '../styles/shared/filter-controls.css';

// The existing callers provide plural English nouns; keep unfamiliar labels unchanged.
const singularNouns = new Map<string, string>([
  ['results', 'result'],
  ['requests', 'request'],
  ['events', 'event'],
  ['claims', 'claim'],
  ['projects', 'project'],
  ['entries', 'entry'],
  ['example records', 'example record'],
]);

export interface FilterChip {
  key: string;
  label: string;
  value: string;
}

export interface FilterSummaryProps {
  chips: readonly FilterChip[];
  count: number;
  total: number;
  noun?: string;
}

interface Props extends FilterSummaryProps {
  onRemove: (key: string) => void;
  onClear: () => void;
}

export function FilterSummary({ chips, count, total, noun = 'results', onRemove, onClear }: Props) {
  const resultCount = useRef<HTMLSpanElement>(null);

  function changeFilters(update: () => void) {
    update();
    resultCount.current?.focus({ preventScroll: true });
  }

  return (
    <div className="filter-summary">
      {chips.length > 0 && (
        <div className="filter-chips" role="group" aria-label="Active filters">
          {chips.map(chip => (
            <button key={chip.key} type="button" className="filter-chip"
              aria-label={`Remove ${chip.label} filter`} onClick={() => changeFilters(() => onRemove(chip.key))}>
              <span><small>{chip.label}</small> {chip.value}</span>
              <Icon name="close" />
            </button>
          ))}
          <button type="button" className="filter-clear" onClick={() => changeFilters(onClear)}>
            Clear filters
          </button>
        </div>
      )}
      <span ref={resultCount} className="filter-result-count" role="status" tabIndex={-1}>
        {count} of {total} {total === 1 ? singularNouns.get(noun) ?? noun : noun}
      </span>
    </div>
  );
}

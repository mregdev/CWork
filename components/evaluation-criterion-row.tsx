import { Check, Square, X } from 'lucide-react';

type Criterion = {
  id: string;
  label: string;
  points: number;
};

function criterionParts(label: string) {
  const colon = label.indexOf(':');
  const heading = (colon >= 0 ? label.slice(0, colon) : label).trim();
  const description = colon >= 0 ? label.slice(colon + 1).trim() : '';
  const separator = heading.indexOf('·');
  return {
    code: (separator >= 0 ? heading.slice(0, separator) : '').trim(),
    title: (separator >= 0 ? heading.slice(separator + 1) : heading).trim(),
    description,
  };
}

export function EvaluationCriterionRow({
  criterion,
  checked,
}: {
  criterion: Criterion;
  checked: boolean | null;
}) {
  const parts = criterionParts(criterion.label);
  const state = checked === null ? 'neutral' : checked ? 'passed' : 'failed';
  return <div className={`evaluation-criterion-row ${state}`}>
    <span className="evaluation-criterion-marker" aria-label={checked === null ? 'Henüz işaretlenmedi' : checked ? 'Başarılı' : 'Başarısız'}>
      {checked === null ? <Square /> : checked ? <Check /> : <X />}
    </span>
    <span className="evaluation-criterion-content">
      <span className="evaluation-criterion-heading">
        {parts.code ? <code>{parts.code}</code> : null}
        <strong>{parts.title}</strong>
      </span>
      {parts.description ? <small>{parts.description}</small> : null}
    </span>
    <b className="evaluation-criterion-points">{criterion.points} puan</b>
  </div>;
}

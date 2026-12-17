import { AlertTriangle, BellRing, CheckCircle2, Clock, MinusCircle } from 'lucide-react';
import { Badge } from '../ui/index.js';
import { DOSE_STATUS } from '../../services/medications.js';

export const DOSE_ICON = { upcoming: Clock, due: BellRing, taken: CheckCircle2, skipped: MinusCircle, missed: AlertTriangle };
const DOSE_TONE = { upcoming: 'slate', due: 'blue', taken: 'green', skipped: 'slate', missed: 'amber' };

/** A dose's status as an icon and a word (never colour alone). */
export function DoseStatus({ status }) {
  const meta = DOSE_STATUS[status] ?? { label: status };
  return <Badge tone={DOSE_TONE[status] ?? 'slate'} icon={DOSE_ICON[status]}>{meta.label}</Badge>;
}

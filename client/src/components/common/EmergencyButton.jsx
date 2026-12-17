import { Link } from 'react-router';
import { Siren } from 'lucide-react';
import clsx from 'clsx';

/** Always-visible entry point to emergency help. Never requires sign-in. */
export function EmergencyButton({ className, compact = false }) {
  return (
    <Link
      to="/emergency"
      className={clsx(
        'inline-flex items-center gap-2 rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-red-700',
        className,
      )}
    >
      <Siren className="h-4 w-4" aria-hidden="true" />
      {compact ? 'Emergency' : 'Emergency help'}
    </Link>
  );
}

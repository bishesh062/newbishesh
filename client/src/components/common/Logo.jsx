import { Link } from 'react-router';
import { APP_NAME } from '../../utils/config.js';

export function Logo({ to = '/' }) {
  return (
    <Link to={to} className="flex items-center gap-2 font-semibold text-slate-900" aria-label={`${APP_NAME} home`}>
      <svg viewBox="0 0 32 32" className="h-8 w-8" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="#0f766e" />
        <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill="#fff" />
      </svg>
      <span className="text-lg tracking-tight">{APP_NAME}</span>
    </Link>
  );
}

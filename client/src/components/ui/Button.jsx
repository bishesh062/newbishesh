import { Link } from 'react-router';
import clsx from 'clsx';
import { Spinner } from './Spinner.jsx';

const variants = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 disabled:bg-brand-700/60',
  secondary: 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-red-600/60',
  ghost: 'text-slate-700 hover:bg-slate-100',
  link: 'text-brand-700 underline-offset-2 hover:underline px-0 py-0',
};
const sizes = {
  sm: 'text-sm px-3 py-1.5 gap-1.5',
  md: 'text-sm px-4 py-2 gap-2',
  lg: 'text-base px-5 py-3 gap-2',
};

/**
 * Button or link styled as a button. Pass `to` for in-app navigation, `href` for external links.
 */
export function Button({ variant = 'primary', size = 'md', loading = false, className, children, to, href, icon: Icon, ...props }) {
  const classes = clsx(
    'inline-flex items-center justify-center rounded-md font-medium transition-colors disabled:cursor-not-allowed',
    variants[variant],
    variant !== 'link' && sizes[size],
    className,
  );
  const content = (
    <>
      {loading ? <Spinner className="h-4 w-4" /> : Icon ? <Icon aria-hidden="true" className="h-4 w-4 shrink-0" /> : null}
      {children}
    </>
  );
  if (to) return <Link to={to} className={classes} {...props}>{content}</Link>;
  if (href) return <a href={href} className={classes} {...props}>{content}</a>;
  return (
    <button type="button" className={classes} disabled={loading || props.disabled} aria-busy={loading || undefined} {...props}>
      {content}
    </button>
  );
}

import {AlertCircle, CheckCircle2, Clock, XCircle} from 'lucide-react';

interface StatusLabelProps {
  tone: 'success' | 'warning' | 'error' | 'neutral';
  label: string;
}

export function StatusLabel({tone, label}: StatusLabelProps) {
  const styles = {
    success: 'text-emerald-700 dark:text-emerald-400',
    warning: 'text-amber-700 dark:text-amber-400',
    error: 'text-red-700 dark:text-red-400',
    neutral: 'text-slate-600 dark:text-slate-400',
  };

  const icons = {
    success: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
    warning: <Clock className="h-3.5 w-3.5 shrink-0" />,
    error: <XCircle className="h-3.5 w-3.5 shrink-0" />,
    neutral: <AlertCircle className="h-3.5 w-3.5 shrink-0" />,
  };

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${styles[tone]}`}>
      {icons[tone]}
      <span>{label}</span>
    </span>
  );
}

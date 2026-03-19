import React from 'react';
import { LucideIcon, TrendingUp, TrendingDown, Minus } from 'lucide-react';

interface StatCardProps {
  label: string;
  value: string | number;
  icon?: LucideIcon;
  iconBg?: string;      // e.g. 'bg-emerald-100'
  iconColor?: string;   // e.g. 'text-emerald-600'
  trend?: number;       // percent change, positive = up, negative = down
  trendLabel?: string;  // e.g. 'vs last week'
  prefix?: string;      // e.g. '₹'
  suffix?: string;      // e.g. 'g'
  onClick?: () => void;
  className?: string;
  /** Gold/amber accent variant for rates screens */
  amber?: boolean;
}

/**
 * StatCard – Navrang ERP KPI Card
 * White bg, 14-16px radius, subtle shadow, icon slot, trend indicator.
 * Design reference: SMydA.png (Dashboard), VicfS.png (Reports), 08iRs.png (Gold Rates)
 */
const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  icon: Icon,
  iconBg,
  iconColor,
  trend,
  trendLabel = 'vs last month',
  prefix = '',
  suffix = '',
  onClick,
  className = '',
  amber = false,
}) => {
  const isClickable = !!onClick;
  const displayIconBg  = iconBg  ?? (amber ? 'bg-amber-100'   : 'bg-emerald-100');
  const displayIconClr = iconColor ?? (amber ? 'text-amber-600' : 'text-emerald-600');
  const valueColor = amber ? 'text-amber-700' : 'text-slate-900';

  const TrendIcon =
    trend === undefined || trend === 0
      ? Minus
      : trend > 0
      ? TrendingUp
      : TrendingDown;
  const trendColor =
    trend === undefined || trend === 0
      ? 'text-slate-400'
      : trend > 0
      ? 'text-emerald-600'
      : 'text-red-500';

  return (
    <div
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={isClickable ? (e) => e.key === 'Enter' && onClick?.() : undefined}
      className={[
        'bg-white rounded-card-lg border border-slate-100 p-4 sm:p-5 flex flex-col gap-3',
        'shadow-card transition-all duration-200',
        isClickable
          ? 'cursor-pointer hover:shadow-card-hover hover:-translate-y-0.5 active:scale-[0.98]'
          : '',
        className,
      ].join(' ')}
    >
      {/* Top row: icon + label */}
      <div className="flex items-start justify-between">
        <span className="text-xs sm:text-sm font-medium text-slate-500 leading-tight">
          {label}
        </span>
        {Icon && (
          <div
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${displayIconBg}`}
          >
            <Icon className={`w-4 h-4 sm:w-5 sm:h-5 ${displayIconClr}`} />
          </div>
        )}
      </div>

      {/* Value */}
      <div className={`text-xl sm:text-2xl font-bold tracking-tight ${valueColor}`}>
        {prefix}
        {typeof value === 'number' ? value.toLocaleString('en-IN') : value}
        {suffix && (
          <span className="text-sm font-medium text-slate-400 ml-1">{suffix}</span>
        )}
      </div>

      {/* Trend */}
      {trend !== undefined && (
        <div className={`flex items-center gap-1 text-xs font-medium ${trendColor}`}>
          <TrendIcon className="w-3.5 h-3.5" />
          <span>
            {Math.abs(trend)}% {trendLabel}
          </span>
        </div>
      )}
    </div>
  );
};

export default StatCard;

import { useWorkspaceUsage } from '@/hooks/use-workspace-usage';
import { cn } from '@/lib/utils';
import { Routes } from '@/routes';
import { ArrowUpRight, Gauge, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface QuotaProps {
  label: string;
  used?: number;
  limit?: number;
  monthlyRemaining?: number;
  unlimited?: boolean;
  help: string;
}

function Quota({ label, used, limit, monthlyRemaining, unlimited, help }: QuotaProps) {
  const { t, i18n } = useTranslation();
  const numeric = typeof used === 'number' && typeof limit === 'number';
  const available = numeric && (limit > 0 || monthlyRemaining !== undefined)
    ? Math.max(0, Math.min(limit > 0 ? limit - used : Infinity, monthlyRemaining ?? Infinity))
    : undefined;
  const percent = numeric && limit > 0 && available !== undefined
    ? Math.max(0, Math.min(100, available / limit * 100))
    : numeric && limit <= 0 && monthlyRemaining !== undefined
      ? (monthlyRemaining > 0 ? 100 : 0)
      : undefined;
  const isUnlimited = unlimited || (numeric && limit <= 0 && monthlyRemaining === undefined);
  const formatter = new Intl.NumberFormat(i18n?.language || 'en');
  const value = isUnlimited ? t('workspace.unlimited', { defaultValue: 'Unlimited' }) :
    available === undefined ? '—' : formatter.format(available);

  return (
    <div className="space-y-1" title={help}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-text-secondary truncate">{label}</span>
        <span className="font-semibold text-text-primary tabular-nums shrink-0">{value}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={isUnlimited ? 100 : percent}
        className="h-1.5 rounded-full bg-border-default/60 overflow-hidden"
      >
        {(isUnlimited || percent !== undefined) && (
          <div className={cn('h-full rounded-full bg-accent-primary', !isUnlimited && percent === 0 && 'bg-state-error')}
            style={{ width: isUnlimited ? '100%' : (percent ?? 0) + '%' }} />
        )}
      </div>
    </div>
  );
}

export function SidebarUsage({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const { data: usage, isFetching, isError } = useWorkspaceUsage();
  const monthlyRemaining = usage && usage.monthly_limit > 0
    ? Math.max(0, usage.monthly_limit - usage.monthly_used)
    : undefined;
  const subscribe = Routes.Pricing;
  const upgrade = t('workspace.upgrade', { defaultValue: 'Upgrade plan' });
  const title = t('workspace.tokenBalance', { defaultValue: 'Token balance' });
  const indicators = (
    <>
      <Quota label={t('workspace.today', { defaultValue: 'Today' })} used={usage?.daily_used}
        limit={usage?.daily_limit} monthlyRemaining={monthlyRemaining} unlimited={usage?.is_unlimited}
        help={t('workspace.dayHelp', { defaultValue: 'Remaining today, within your current monthly quota.' })} />
      <Quota label={t('workspace.week', { defaultValue: 'This week' })} used={usage?.weekly_used}
        limit={usage?.weekly_limit} monthlyRemaining={monthlyRemaining} unlimited={usage?.is_unlimited}
        help={t('workspace.weekHelp', { defaultValue: 'Weekly estimate: daily allowance × 7, usage since Monday. Daily and monthly limits still apply.' })} />
    </>
  );

  if (collapsed) {
    return (
      <div className="flex shrink-0 flex-col items-center gap-2 px-2 py-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <Link to={Routes.UserSetting + Routes.Subscription} aria-label={title}
              className="grid size-10 place-items-center rounded-lg border border-border-button text-text-secondary hover:bg-bg-card">
              <Gauge className="size-4" />
            </Link>
          </TooltipTrigger>
          <TooltipContent side="right" className="w-52 space-y-2 p-3">
            <div className="font-semibold">{title}</div>
            {indicators}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Link to={subscribe} onClick={onNavigate} data-testid="sidebar-upgrade-button-collapsed"
              aria-label={upgrade} className="grid size-10 place-items-center rounded-lg bg-accent-primary text-white hover:opacity-90">
              <Zap className="size-4" />
            </Link>
          </TooltipTrigger>
          <TooltipContent side="right">{upgrade}</TooltipContent>
        </Tooltip>
      </div>
    );
  }
  return (
    <section className="mx-3 mb-3 mt-2 shrink-0 space-y-3 rounded-xl border border-border-button bg-bg-card/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
          <Gauge className="size-3.5 text-accent-primary" /> {title}
        </div>
        {usage?.plan?.name && <span className="truncate rounded-md bg-bg-input px-1.5 py-0.5 text-[10px] font-medium text-text-secondary">{usage.plan.name}</span>}
      </div>
      <div className="space-y-2.5">
        {indicators}
        <p className="text-[10px] leading-tight text-text-secondary/80">
          {isError ? t('workspace.usageUnavailable', { defaultValue: 'Usage unavailable' })
            : isFetching && !usage ? t('workspace.loading', { defaultValue: 'Loading usage…' })
            : t('workspace.weekEstimate', { defaultValue: 'Weekly estimate · resets Monday' })}
        </p>
      </div>
      <Link to={subscribe} onClick={onNavigate} data-testid="sidebar-upgrade-button"
        className="flex min-h-9 items-center justify-between gap-2 rounded-lg bg-accent-primary px-3 py-2 text-xs font-semibold text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
        <span className="flex items-center gap-2"><Zap className="size-3.5" />{upgrade}</span>
        <ArrowUpRight className="size-3.5 shrink-0" />
      </Link>
    </section>
  );
}

import React, { useMemo } from 'react';
import { Activity, AlertTriangle, Clock3, RefreshCw, ShieldAlert } from 'lucide-react';
import { CalamityEvent } from '../types/disaster';
import { LiveFeedStats } from '../services/liveFeedService';

type Props = {
  events: CalamityEvent[];
  feedStats: LiveFeedStats;
  isOnline: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  onSelectEvent: (event: CalamityEvent) => void;
};

export const AgencyMonitoringDashboard: React.FC<Props> = ({
  events,
  feedStats,
  isOnline,
  isRefreshing,
  onRefresh,
  onSelectEvent,
}) => {
  const recentEvents = useMemo(() => [...events]
    .sort((a, b) => new Date(b.updatedAt || b.occurredAt).getTime() - new Date(a.updatedAt || a.occurredAt).getTime())
    .slice(0, 10), [events]);
  const criticalCount = events.filter(event => event.severity === 'CRITICAL').length;
  const highCount = events.filter(event => event.severity === 'HIGH').length;
  const liveCount = events.filter(event => event.isLiveFeed).length;
  const statusColor = !isOnline ? 'text-amber-300' : criticalCount ? 'text-rose-300' : 'text-emerald-300';

  return (
    <section className="max-w-5xl mx-auto space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-sky-300"><Activity className="h-4 w-4" />Agency Monitoring</div>
          <h1 className="mt-1 text-xl font-black text-white">Public Hazard Situation Overview</h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">Read-only summary of this app&apos;s public disaster feeds. This is not an authenticated government command system; verify warnings with the responsible local authority.</p>
        </div>
        <button onClick={onRefresh} disabled={!isOnline || isRefreshing} className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-bold text-slate-200 disabled:cursor-not-allowed disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 text-cyan-300 ${isRefreshing ? 'animate-spin' : ''}`} />Refresh feeds
        </button>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { title: 'Monitored incidents', value: events.length, color: 'text-white', icon: <Activity className="h-4 w-4" /> },
          { title: 'Critical alerts', value: criticalCount, color: 'text-rose-300', icon: <ShieldAlert className="h-4 w-4" /> },
          { title: 'High alerts', value: highCount, color: 'text-amber-300', icon: <AlertTriangle className="h-4 w-4" /> },
          { title: 'Live-feed incidents', value: liveCount, color: 'text-cyan-300', icon: <Clock3 className="h-4 w-4" /> },
        ].map(metric => (
          <article key={metric.title} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
            <div className={`flex items-center gap-2 text-xs ${metric.color}`}>{metric.icon}<span>{metric.title}</span></div>
            <p className={`mt-2 text-2xl font-black ${metric.color}`}>{metric.value}</p>
          </article>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-white">Recent incident updates</h2>
          <div className={`text-xs font-semibold ${statusColor}`}>{!isOnline ? 'Offline · cached data' : criticalCount ? `${criticalCount} critical alert${criticalCount === 1 ? '' : 's'}` : 'No critical alerts in this feed'}</div>
        </div>
        {recentEvents.length ? (
          <div className="space-y-2">
            {recentEvents.map(event => (
              <button key={event.id} onClick={() => onSelectEvent(event)} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-left hover:border-slate-600">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-100">{event.name}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">{event.city}, {event.country} · {event.source}</span>
                </span>
                <span className={`rounded-md px-2 py-1 text-[10px] font-black ${event.severity === 'CRITICAL' ? 'bg-rose-950 text-rose-300' : event.severity === 'HIGH' ? 'bg-amber-950 text-amber-300' : 'bg-slate-800 text-slate-300'}`}>{event.severity}</span>
              </button>
            ))}
          </div>
        ) : <p className="text-sm text-slate-400">No incidents are available in the current data set.</p>}
        <p className="mt-3 text-[11px] text-slate-500">Feed sync: {feedStats.lastUpdated || 'Not yet synced'} · USGS: {feedStats.usgsCount} · NASA: {feedStats.nasaCount} · Weather: {feedStats.weatherCount}</p>
      </div>
    </section>
  );
};

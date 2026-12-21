import React, { useMemo, useState } from 'react';
import { CalamityEvent } from '../types/disaster';
import { UserGeoLocation, calculatePreciseDistanceKm } from '../utils/geolocationUtils';
import { copyToClipboard } from '../utils/clipboardUtils';
import { Check, Copy, MapPin, Plus, Share2, ShieldAlert, Trash2, Users } from 'lucide-react';

type SafetyZone = {
  id: string;
  name: string;
  kind: string;
  lat: number;
  lng: number;
};

type FamilyMember = {
  id: string;
  name: string;
  status: 'safe' | 'need_help' | 'unreachable';
  updatedAt: number;
};

type Props = {
  mode: 'zones' | 'family';
  events: CalamityEvent[];
  userLocation: UserGeoLocation | null;
  onSelectEvent: (event: CalamityEvent) => void;
};

const ZONES_KEY = 'disaster_pulse_safety_zones_v1';
const FAMILY_KEY = 'disaster_pulse_family_checkins_v1';

function readStored<T>(key: string, fallback: T): T {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) as T : fallback;
  } catch {
    return fallback;
  }
}

export const SafetyConnections: React.FC<Props> = ({ mode, events, userLocation, onSelectEvent }) => {
  const [zones, setZones] = useState<SafetyZone[]>(() => readStored(ZONES_KEY, []));
  const [family, setFamily] = useState<FamilyMember[]>(() => readStored(FAMILY_KEY, []));
  const [zoneName, setZoneName] = useState('');
  const [zoneKind, setZoneKind] = useState('Home');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [memberName, setMemberName] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const risksByZone = useMemo(() => zones.map(zone => ({
    zone,
    nearby: events
      .map(event => ({
        event,
        distance: calculatePreciseDistanceKm(zone.lat, zone.lng, event.coordinates.lat, event.coordinates.lng),
      }))
      .filter(item => item.distance <= 150)
      .sort((a, b) => a.distance - b.distance),
  })), [events, zones]);

  const persist = <T,>(key: string, value: T, update: (value: T) => void) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      update(value);
      setError('');
    } catch {
      setError('Could not save this update on this device. Check available storage and try again.');
    }
  };

  const addZone = (event: React.FormEvent) => {
    event.preventDefault();
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!zoneName.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      setError('Enter a location name and valid latitude/longitude coordinates.');
      return;
    }
    persist(ZONES_KEY, [...zones, { id: crypto.randomUUID(), name: zoneName.trim(), kind: zoneKind, lat, lng }], setZones);
    setZoneName('');
    setLatitude('');
    setLongitude('');
  };

  const addCurrentLocation = () => {
    if (!userLocation) return;
    const zone: SafetyZone = {
      id: crypto.randomUUID(),
      name: userLocation.name || 'Current location',
      kind: 'Current location',
      lat: userLocation.lat,
      lng: userLocation.lng,
    };
    persist(ZONES_KEY, [...zones, zone], setZones);
  };

  const addMember = (event: React.FormEvent) => {
    event.preventDefault();
    if (!memberName.trim()) {
      setError('Enter a family member name before adding them.');
      return;
    }
    const next = [...family, { id: crypto.randomUUID(), name: memberName.trim(), status: 'unreachable' as const, updatedAt: Date.now() }];
    persist(FAMILY_KEY, next, setFamily);
    setMemberName('');
  };

  const updateMember = (memberId: string, status: FamilyMember['status']) => {
    persist(FAMILY_KEY, family.map(member => member.id === memberId
      ? { ...member, status, updatedAt: Date.now() }
      : member), setFamily);
  };

  const shareCheckIn = async () => {
    const summary = family.length
      ? `Disaster Pulse family check-in:\n${family.map(member => `${member.name}: ${member.status.replace('_', ' ')}`).join('\n')}`
      : 'Disaster Pulse family check-in: no family members have been added yet.';
    try {
      if ('share' in navigator) {
        await navigator.share({ title: 'Family safety check-in', text: summary });
        setNotice('Check-in shared.');
      } else {
        const copied = await copyToClipboard(summary);
        if (!copied) throw new Error('Clipboard access is unavailable.');
        setNotice('Check-in copied. Send it to your family using your preferred messaging app.');
      }
      setError('');
    } catch (shareError) {
      if (shareError instanceof Error && shareError.name === 'AbortError') return;
      setError(shareError instanceof Error ? shareError.message : 'Could not share the check-in.');
    }
  };

  return (
    <section className="max-w-3xl mx-auto rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6 space-y-5">
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-amber-500/15 p-2 text-amber-400">
          {mode === 'zones' ? <MapPin className="h-5 w-5" /> : <Users className="h-5 w-5" />}
        </div>
        <div>
          <h1 className="text-lg font-black text-white">{mode === 'zones' ? 'My Safety Zones' : 'Family Safety Check'}</h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            {mode === 'zones'
              ? 'Save important places on this device and see reported hazards within 150 km.'
              : 'Record a check-in and share the summary with your family. Updates are stored on this device; they are not synced between accounts.'}
          </p>
        </div>
      </header>

      {mode === 'zones' ? (
        <>
          <form onSubmit={addZone} className="grid gap-2 sm:grid-cols-2">
            <input value={zoneName} onChange={event => setZoneName(event.target.value)} placeholder="Location name (e.g. Home)" aria-label="Location name" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500" />
            <select value={zoneKind} onChange={event => setZoneKind(event.target.value)} aria-label="Location type" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white">
              <option>Home</option><option>Work</option><option>School</option><option>Other</option>
            </select>
            <input type="number" step="any" min="-90" max="90" value={latitude} onChange={event => setLatitude(event.target.value)} placeholder="Latitude" aria-label="Latitude" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500" />
            <input type="number" step="any" min="-180" max="180" value={longitude} onChange={event => setLongitude(event.target.value)} placeholder="Longitude" aria-label="Longitude" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500" />
            <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400 sm:col-span-2"><Plus className="h-4 w-4" />Save location</button>
          </form>
          {userLocation && (
            <button onClick={addCurrentLocation} className="text-xs font-semibold text-sky-300 hover:text-sky-200">
              Save current location ({userLocation.lat.toFixed(4)}, {userLocation.lng.toFixed(4)})
            </button>
          )}
          {risksByZone.length === 0 && <p className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-400">No saved locations yet. Add one above to monitor its nearby hazards.</p>}
          <div className="space-y-3">
            {risksByZone.map(({ zone, nearby }) => (
              <article key={zone.id} className="rounded-xl border border-slate-800 bg-slate-950 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div><h2 className="font-bold text-white">{zone.name}</h2><p className="text-xs text-slate-500">{zone.kind} · {zone.lat.toFixed(4)}, {zone.lng.toFixed(4)}</p></div>
                  <button aria-label={`Remove ${zone.name}`} onClick={() => persist(ZONES_KEY, zones.filter(item => item.id !== zone.id), setZones)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-950 hover:text-rose-300"><Trash2 className="h-4 w-4" /></button>
                </div>
                <p className={`mt-3 flex items-center gap-2 text-xs font-semibold ${nearby.some(item => item.event.severity === 'CRITICAL' || item.event.severity === 'HIGH') ? 'text-rose-300' : 'text-emerald-300'}`}>
                  {nearby.some(item => item.event.severity === 'CRITICAL' || item.event.severity === 'HIGH') ? <ShieldAlert className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                  {nearby.length ? `${nearby.length} reported incident${nearby.length === 1 ? '' : 's'} within 150 km` : 'No reported incidents within 150 km'}
                </p>
                {nearby.slice(0, 3).map(({ event, distance }) => (
                  <button key={event.id} onClick={() => onSelectEvent(event)} className="mt-2 flex w-full items-center justify-between gap-3 rounded-lg border border-slate-800 px-3 py-2 text-left text-xs hover:border-slate-600">
                    <span className="truncate text-slate-200">{event.name}</span><span className="shrink-0 text-amber-300">{distance} km · {event.severity}</span>
                  </button>
                ))}
              </article>
            ))}
          </div>
        </>
      ) : (
        <>
          <form onSubmit={addMember} className="flex gap-2">
            <input value={memberName} onChange={event => setMemberName(event.target.value)} placeholder="Family member name" aria-label="Family member name" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500" />
            <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-2 text-sm font-bold text-slate-950"><Plus className="h-4 w-4" />Add</button>
          </form>
          {family.length === 0 && <p className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-400">Add family members to record their safety status on this device.</p>}
          <div className="space-y-2">
            {family.map(member => (
              <div key={member.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 p-3">
                <div><p className="font-semibold text-white">{member.name}</p><p className="text-[11px] text-slate-500">Updated {new Date(member.updatedAt).toLocaleString()}</p></div>
                <div className="flex items-center gap-2">
                  <select value={member.status} onChange={event => updateMember(member.id, event.target.value as FamilyMember['status'])} aria-label={`${member.name} safety status`} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white">
                    <option value="unreachable">Not checked in</option><option value="safe">Safe</option><option value="need_help">Needs help</option>
                  </select>
                  <button aria-label={`Remove ${member.name}`} onClick={() => persist(FAMILY_KEY, family.filter(item => item.id !== member.id), setFamily)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-950 hover:text-rose-300"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
            ))}
          </div>
          <button onClick={shareCheckIn} className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-sky-500/40 bg-sky-950/40 px-3 py-2.5 text-sm font-bold text-sky-200 hover:bg-sky-950/70">
            {typeof navigator !== 'undefined' && 'share' in navigator ? <Share2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            Share family check-in
          </button>
        </>
      )}
      {notice && <p role="status" className="text-xs text-emerald-300">{notice}</p>}
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    </section>
  );
};

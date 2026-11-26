import { Compass, MapPin, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatNigeriaLocation,
  NIGERIA_STATES,
  parseNigeriaLocation,
  TOTAL_NIGERIA_LGAS,
} from '../data/nigeriaLocations';

interface NigeriaLocationPickerProps {
  value: string;
  onChange: (nextLocation: string) => void;
  onUseGps?: () => void;
  isLocating?: boolean;
  label?: string;
  compact?: boolean;
}

interface SearchMatchItem {
  state: string;
  lga: string;
  isStateDefault?: boolean;
}

function findExactStateByQuery(rawQuery: string) {
  const normalized = rawQuery
    .trim()
    .toLowerCase()
    .replace(/\s+state$/i, '')
    .trim();
  if (!normalized) return undefined;
  if (normalized === 'abuja' || normalized === 'fct abuja') {
    return NIGERIA_STATES.find((s) => s.state === 'FCT');
  }
  return NIGERIA_STATES.find((s) => s.state.toLowerCase() === normalized);
}

export function NigeriaLocationPicker({
  value,
  onChange,
  onUseGps,
  isLocating = false,
  label = 'State & Local Government Area (All 36 States + FCT)',
  compact = false,
}: NigeriaLocationPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  const parsed = useMemo(() => parseNigeriaLocation(value), [value]);

  const currentStateObj = useMemo(
    () =>
      NIGERIA_STATES.find((s) => s.state === parsed.state) ??
      NIGERIA_STATES[24],
    [parsed.state]
  );

  const searchMatches = useMemo<SearchMatchItem[]>(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const normalizedQ = q.replace(/\s+state$/i, '').trim();
    const results: SearchMatchItem[] = [];
    const seen = new Set<string>();

    for (const s of NIGERIA_STATES) {
      const stateLower = s.state.toLowerCase();
      const isAbujaQuery =
        s.state === 'FCT' && ('abuja'.includes(normalizedQ) || 'fct'.includes(normalizedQ));
      const stateMatch = stateLower.includes(normalizedQ) || isAbujaQuery;

      if (stateMatch) {
        const key = `STATE:${s.state}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push({
            state: s.state,
            lga: s.capitalLga,
            isStateDefault: true,
          });
        }
      }

      for (const lga of s.lgas) {
        if (stateMatch || lga.toLowerCase().includes(normalizedQ)) {
          const key = `${lga},${s.state}`;
          if (!seen.has(key)) {
            seen.add(key);
            results.push({ state: s.state, lga });
          }
          if (results.length >= 25) return results;
        }
      }
    }
    return results;
  }, [search]);

  function commitSelection(nextLocation: string) {
    onChange(nextLocation);
    setSearch('');
    setIsSearchOpen(false);
  }

  function handleSearchChange(rawValue: string) {
    setSearch(rawValue);
    setIsSearchOpen(Boolean(rawValue.trim()));

    const exactState = findExactStateByQuery(rawValue);
    if (exactState) {
      onChange(formatNigeriaLocation(exactState.capitalLga, exactState.state));
    }
  }

  function handleBlurOrOutside() {
    if (!isSearchOpen && !search.trim()) return;
    if (search.trim()) {
      const exactState = findExactStateByQuery(search);
      if (exactState) {
        onChange(formatNigeriaLocation(exactState.capitalLga, exactState.state));
      } else if (searchMatches.length > 0) {
        const top = searchMatches[0];
        onChange(formatNigeriaLocation(top.lga, top.state));
      }
      setSearch('');
    }
    setIsSearchOpen(false);
  }

  useEffect(() => {
    function onDocPointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        handleBlurOrOutside();
      }
    }
    document.addEventListener('mousedown', onDocPointerDown);
    return () => document.removeEventListener('mousedown', onDocPointerDown);
  });

  const showDropdown = isSearchOpen && search.trim().length > 0;

  return (
    <div ref={containerRef} className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-primary">{label}</span>
        {onUseGps && (
          <button
            type="button"
            onClick={onUseGps}
            disabled={isLocating}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-semibold text-text-primary transition-colors hover:bg-primary"
          >
            <Compass className="h-3.5 w-3.5" />
            {isLocating ? 'Locating...' : 'Use GPS'}
          </button>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 rounded-[12px] border border-border-soft bg-bg px-3 py-2 text-xs">
        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-text-primary">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="truncate">
            Selected: {formatNigeriaLocation(parsed.lga, parsed.state)}
          </span>
        </span>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary" />
        <input
          type="search"
          value={search}
          onFocus={() => {
            if (search.trim()) setIsSearchOpen(true);
          }}
          onChange={(e) => handleSearchChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setSearch('');
              setIsSearchOpen(false);
            } else if (e.key === 'Enter' && searchMatches.length > 0) {
              e.preventDefault();
              const top = searchMatches[0];
              commitSelection(formatNigeriaLocation(top.lga, top.state));
            }
          }}
          placeholder={`Search any State or ${TOTAL_NIGERIA_LGAS} LGAs...`}
          aria-label="Search Nigerian state or local government"
          className={`w-full rounded-[14px] border border-border-soft bg-primary-soft pr-3 pl-9 text-xs text-text-primary transition-all duration-150 placeholder:text-text-secondary/80 focus:border-primary focus:ring-2 focus:ring-primary/30 focus:outline-none ${
            compact ? 'min-h-[40px]' : 'min-h-[44px]'
          }`}
        />

        {showDropdown && (
          <div className="absolute right-0 left-0 z-40 mt-1.5 max-h-48 space-y-1 overflow-y-auto rounded-[14px] border border-border-soft bg-surface p-1.5 shadow-xl">
            {searchMatches.length === 0 ? (
              <p className="px-2 py-3 text-center text-xs text-text-secondary">
                No Nigerian State or LGA matched &ldquo;{search}&rdquo;.
              </p>
            ) : (
              searchMatches.map((m) => {
                const formatted = formatNigeriaLocation(m.lga, m.state);
                const isSelected = formatted === value && !m.isStateDefault;
                const key = m.isStateDefault ? `state:${m.state}` : formatted;
                return (
                  <button
                    key={key}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitSelection(formatted);
                    }}
                    onClick={() => commitSelection(formatted)}
                    className={`flex min-h-[38px] w-full cursor-pointer items-center justify-between rounded-[12px] px-2.5 text-left text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'bg-primary text-text-primary'
                        : 'text-text-primary hover:bg-primary-soft'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <MapPin className="h-3 w-3 shrink-0 opacity-75" />
                      <span className="truncate">
                        {m.isStateDefault
                          ? `${m.state === 'FCT' ? 'FCT Abuja' : `${m.state} State`} (${m.lga})`
                          : m.lga}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 text-[11px] ${
                        isSelected ? 'text-text-primary' : 'text-text-secondary'
                      }`}
                    >
                      {m.isStateDefault ? 'Select State' : m.state}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-text-secondary">
            State ({NIGERIA_STATES.length})
          </label>
          <select
            aria-label="Select Nigerian State"
            value={currentStateObj.state}
            onChange={(e) => {
              const nextState =
                NIGERIA_STATES.find((s) => s.state === e.target.value) ??
                NIGERIA_STATES[0];
              commitSelection(
                formatNigeriaLocation(nextState.capitalLga, nextState.state)
              );
            }}
            className={`w-full rounded-[14px] border border-border-soft bg-bg px-2.5 text-xs font-semibold text-text-primary transition-all duration-150 focus:border-primary focus:ring-2 focus:ring-primary/30 focus:outline-none ${
              compact ? 'min-h-[42px]' : 'min-h-[46px]'
            }`}
          >
            {NIGERIA_STATES.map((s) => (
              <option key={s.state} value={s.state}>
                {s.state === 'FCT' ? 'FCT (Abuja)' : `${s.state} State`}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-text-secondary">
            LGA ({currentStateObj.lgas.length})
          </label>
          <select
            aria-label="Select Local Government Area"
            value={parsed.lga}
            onChange={(e) =>
              commitSelection(
                formatNigeriaLocation(e.target.value, currentStateObj.state)
              )
            }
            className={`w-full rounded-[14px] border border-border-soft bg-bg px-2.5 text-xs font-semibold text-text-primary transition-all duration-150 focus:border-primary focus:ring-2 focus:ring-primary/30 focus:outline-none ${
              compact ? 'min-h-[42px]' : 'min-h-[46px]'
            }`}
          >
            {currentStateObj.lgas.map((lga) => (
              <option key={lga} value={lga}>
                {lga}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}

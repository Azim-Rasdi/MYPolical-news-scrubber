import React, { useMemo, useState } from 'react';
import { ArrowUpRight, ExternalLink, RefreshCw, Search, X } from 'lucide-react';
import { DEWAN_RAKYAT_BASELINE } from '../data/dewanRakyat';
import { HEADLINES_ONLY, postJson } from '../lib/api';
import { sanitizeHttpUrl } from '../lib/exports';
import type {
  ParliamentBloc,
  ParliamentLiveCheck,
  ParliamentPartySeat,
} from '../types';
import { ParliamentHemicycle } from './ParliamentHemicycle';

interface ParliamentViewProps {
  onSearchNewsForParty: (query: string) => void;
}

const BLOC_FILTERS: Array<{ id: ParliamentBloc | 'all'; label: string }> = [
  { id: 'all', label: 'All Blocs' },
  { id: 'government', label: 'Government' },
  { id: 'confidence_supply', label: 'Confidence & Supply' },
  { id: 'opposition', label: 'Opposition' },
  { id: 'vacant', label: 'Vacant' },
];

const BLOC_DISPLAY: Record<ParliamentBloc, string> = {
  government: 'Government',
  confidence_supply: 'Confidence & Supply',
  opposition: 'Opposition',
  vacant: 'Vacant',
};

const BLOC_TEXT_COLOR: Record<ParliamentBloc, string> = {
  government: 'text-[#ea2804]',
  confidence_supply: 'text-[#2b9a66]',
  opposition: 'text-[#202020]',
  vacant: 'text-[#646464]',
};

export const ParliamentView: React.FC<ParliamentViewProps> = ({ onSearchNewsForParty }) => {
  const snapshot = DEWAN_RAKYAT_BASELINE;
  const [colorMode, setColorMode] = useState<'bloc' | 'party'>('bloc');
  const [blocFilter, setBlocFilter] = useState<ParliamentBloc | 'all'>('all');
  const [partyQuery, setPartyQuery] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);

  const [liveCheck, setLiveCheck] = useState<ParliamentLiveCheck | null>(null);
  const [isCheckingLive, setIsCheckingLive] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const selectedParty: ParliamentPartySeat | null = useMemo(
    () => (selectedPartyId ? snapshot.coalitions.find((c) => c.id === selectedPartyId) ?? null : null),
    [selectedPartyId, snapshot.coalitions]
  );

  const filteredParties = useMemo(() => {
    const q = partyQuery.trim().toLowerCase();
    return snapshot.coalitions.filter((party) => {
      if (blocFilter !== 'all' && party.bloc !== blocFilter) return false;
      if (q) {
        const hay = `${party.shortName} ${party.fullName} ${party.coalition} ${party.leader} ${party.region} ${party.supportNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.coalitions, blocFilter, partyQuery]);

  const coalitionRollup = useMemo(() => {
    const map = new Map<string, { coalition: string; bloc: ParliamentBloc; seats: number; parties: string[] }>();
    for (const p of snapshot.coalitions) {
      const key = `${p.bloc}:${p.coalition}`;
      const existing = map.get(key);
      if (existing) {
        existing.seats += p.seats;
        existing.parties.push(`${p.shortName} (${p.seats})`);
      } else {
        map.set(key, {
          coalition: p.coalition,
          bloc: p.bloc,
          seats: p.seats,
          parties: [`${p.shortName} (${p.seats})`],
        });
      }
    }
    return Array.from(map.values());
  }, [snapshot.coalitions]);

  // "Perikatan Nasional (PN)" and "Barisan Nasional (Opposition)" become PN and BN.
  const oppositionBreakdown = coalitionRollup
    .filter((c) => c.bloc === 'opposition')
    .map((c) => `${c.coalition.replace(/\s*\(.*\)/, '').split(' ').map((w) => w[0]).join('')} (${c.seats})`)
    .join(' · ');

  const handleCheckLiveUpdates = async () => {
    setIsCheckingLive(true);
    setLiveError(null);
    try {
      const data = await postJson<ParliamentLiveCheck>(
        '/api/parliament',
        { asOfDate: snapshot.asOfDate },
        'Request failed'
      );
      setLiveCheck(data);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Unable to check for Parliament updates right now.');
    } finally {
      setIsCheckingLive(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Numeric Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-[#202020]/12 rounded-[10px] px-4 sm:px-5 py-4">
          <div className="text-xs font-mono text-[#646464]">Government Bench</div>
          <div className="mt-1 text-3xl sm:text-4xl font-bold tabular-nums tracking-[-0.03em] text-[#ea2804]">
            {snapshot.governmentTotal}
          </div>
          <div className="mt-1 text-xs text-[#575757]">PH · GPS · GRS · Allies</div>
        </div>

        <div className="bg-white border border-[#202020]/12 rounded-[10px] px-4 sm:px-5 py-4">
          <div className="text-xs font-mono text-[#646464]">Confidence &amp; Supply</div>
          <div className="mt-1 text-3xl sm:text-4xl font-bold tabular-nums tracking-[-0.03em] text-[#2b9a66]">
            {snapshot.confidenceAndSupplyTotal}
          </div>
          <div className="mt-1 text-xs text-[#575757]">
            Total aligned: {snapshot.governmentTotal + snapshot.confidenceAndSupplyTotal}
          </div>
        </div>

        <div className="bg-white border border-[#202020]/12 rounded-[10px] px-4 sm:px-5 py-4">
          <div className="text-xs font-mono text-[#646464]">Opposition Bench</div>
          <div className="mt-1 text-3xl sm:text-4xl font-bold tabular-nums tracking-[-0.03em] text-[#202020]">
            {snapshot.oppositionTotal}
          </div>
          <div className="mt-1 text-xs text-[#575757]">{oppositionBreakdown}</div>
        </div>

        <div className="bg-[#f3f0e8] border border-[#202020]/12 rounded-[10px] px-4 sm:px-5 py-4">
          <div className="text-xs font-mono text-[#646464]">Vacant / Majority</div>
          <div className="mt-1 text-3xl sm:text-4xl font-bold tabular-nums tracking-[-0.03em] text-[#202020]">
            {snapshot.vacantSeats}
            <span className="text-base font-mono font-normal text-[#646464] ml-2">
              / {snapshot.simpleMajorityFilled} needed
            </span>
          </div>
          <div className="mt-1 text-xs text-[#575757]">{snapshot.filledSeats} active of {snapshot.totalSeats} seats</div>
        </div>
      </section>

      {/* Main Split: Hemicycle Chart + Selected Party Inspector / Coalition Rollup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 min-w-0">
          <ParliamentHemicycle
            snapshot={snapshot}
            colorMode={colorMode}
            onColorModeChange={setColorMode}
            selectedPartyId={selectedPartyId}
            activeBlocFilter={blocFilter}
            onSelectParty={(p) => setSelectedPartyId(p ? p.id : null)}
          />
        </div>

        <aside className="lg:col-span-4 space-y-4">
          {selectedParty ? (
            <div className="bg-[#202020] text-[#fcfcfc] rounded-[16px] p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-mono text-[#fcfcfc]/70">
                    {BLOC_DISPLAY[selectedParty.bloc]} · {selectedParty.region}
                  </div>
                  <h3 className="mt-1 text-xl font-bold tracking-[-0.02em]">
                    {selectedParty.shortName}
                  </h3>
                  <p className="text-xs text-[#fcfcfc]/75 mt-0.5">{selectedParty.fullName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPartyId(null)}
                  aria-label="Clear selected party"
                  className="w-8 h-8 rounded-full border border-white/20 flex items-center justify-center text-[#fcfcfc]/80 hover:text-white hover:border-white/50 transition-colors shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex items-baseline gap-2 pt-2 border-t border-white/15">
                <span className="text-4xl font-bold tabular-nums">{selectedParty.seats}</span>
                <span className="text-xs font-mono text-[#fcfcfc]/70">
                  {selectedParty.seats === 1 ? 'seat' : 'seats'} (
                  {((selectedParty.seats / snapshot.totalSeats) * 100).toFixed(1)}% of 222)
                </span>
              </div>

              <dl className="space-y-2 text-xs border-t border-white/15 pt-3">
                <div className="flex justify-between gap-3">
                  <dt className="text-[#fcfcfc]/60 shrink-0">Coalition</dt>
                  <dd className="text-right font-medium text-[#fcfcfc]">{selectedParty.coalition}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#fcfcfc]/60 shrink-0">Key Leader</dt>
                  <dd className="text-right font-medium text-[#fcfcfc]">{selectedParty.leader}</dd>
                </div>
              </dl>

              <p className="text-xs text-[#fcfcfc]/80 leading-relaxed pt-1">
                {selectedParty.supportNote}
              </p>

              <button
                type="button"
                onClick={() => onSearchNewsForParty(selectedParty.searchTerm)}
                className="w-full inline-flex items-center justify-center gap-2 h-[42px] px-5 rounded-full bg-[#ea2804] text-white text-xs font-semibold hover:bg-[#c01f00] transition-colors"
              >
                <span>Search feed for {selectedParty.shortName}</span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="bg-white border border-[#202020]/12 rounded-[16px] overflow-hidden">
              <div className="px-5 py-3.5 bg-[#f3f0e8] border-b border-[#202020]/12">
                <h3 className="text-sm font-semibold text-[#202020]">Coalition Rollup</h3>
              </div>
              <div className="divide-y divide-[#202020]/10">
                {coalitionRollup.map((row) => (
                  <div
                    key={`${row.bloc}:${row.coalition}`}
                    className="px-5 py-3 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#202020]">{row.coalition}</div>
                      <div className="mt-0.5 text-[#646464] leading-snug">
                        {row.parties.join(' · ')}
                      </div>
                    </div>
                    <div className={`text-base font-bold font-mono tabular-nums shrink-0 ${BLOC_TEXT_COLOR[row.bloc]}`}>
                      {row.seats}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Methodological attribution note */}
          <div className="bg-[#f3f0e8] border border-[#202020]/12 rounded-[10px] p-4 space-y-2 text-xs text-[#3a3a3a] leading-relaxed">
            <div className="font-semibold text-[#202020]">
              Why 126 and 130 both appear in news reports
            </div>
            <p>{snapshot.reconciliationNote}</p>
            <p className="font-mono text-[11px] text-[#646464]">
              Snapshot date: {snapshot.asOfDate}
            </p>
          </div>
        </aside>
      </div>

      {/* Filterable Party & Affiliation Table */}
      <section className="bg-white border border-[#202020]/12 rounded-[16px] overflow-hidden">
        <div className="px-4 sm:px-6 py-4 bg-[#f3f0e8] border-b border-[#202020]/12 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-[#202020] tracking-[-0.015em]">
              Party Affiliations &amp; Support Ledger
            </h2>
            <p className="text-xs text-[#575757] mt-0.5">
              Declared coalition stance, component leadership, and parliamentary notes.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative sm:w-60">
              <Search className="w-4 h-4 text-[#8d8d8d] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                value={partyQuery}
                onChange={(e) => setPartyQuery(e.target.value)}
                placeholder="Search party, leader, state…"
                aria-label="Search party affiliations"
                className="w-full h-[38px] pl-10 pr-4 rounded-full border border-[#202020]/15 bg-white text-xs text-[#202020] placeholder:text-[#8d8d8d]"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0">
              {BLOC_FILTERS.map((bf) => {
                const active = blocFilter === bf.id;
                return (
                  <button
                    key={bf.id}
                    type="button"
                    onClick={() => {
                      setBlocFilter(bf.id);
                      setSelectedPartyId(null);
                    }}
                    className={`min-h-[34px] px-3.5 rounded-full border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[#202020] border-[#202020] text-[#fcfcfc]'
                        : 'bg-white border-[#202020]/15 text-[#575757] hover:border-[#202020]/40'
                    }`}
                  >
                    {bf.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#202020]/12 text-[11px] font-mono text-[#646464] bg-[#f9f7f3]">
                <th className="py-3 px-4 sm:px-6 font-medium">Party</th>
                <th className="py-3 px-3 font-medium">Coalition &amp; Bloc</th>
                <th className="py-3 px-3 font-medium text-right">Seats</th>
                <th className="py-3 px-3 font-medium hidden md:table-cell">Leader</th>
                <th className="py-3 px-3 font-medium hidden lg:table-cell">Parliamentary Position</th>
                <th className="py-3 px-4 sm:px-6 font-medium text-right">News</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#202020]/10 text-sm">
              {filteredParties.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-6 text-center text-sm text-[#646464]">
                    No parties match that filter.
                  </td>
                </tr>
              ) : (
                filteredParties.map((party) => {
                  const isSelected = selectedPartyId === party.id;
                  return (
                    <tr
                      key={party.id}
                      onClick={() => setSelectedPartyId(isSelected ? null : party.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#f3f0e8]' : 'hover:bg-[#f9f7f3]'
                      }`}
                    >
                      <td className="py-3.5 px-4 sm:px-6 align-top">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${
                              party.bloc === 'vacant'
                                ? 'bg-[#f9f7f3] border border-dashed border-[#8d8d8d]'
                                : ''
                            }`}
                            style={party.bloc === 'vacant' ? undefined : { backgroundColor: party.color }}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <button
                              type="button"
                              aria-pressed={isSelected}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedPartyId(isSelected ? null : party.id);
                              }}
                              className="font-semibold text-[#202020] text-left"
                            >
                              {party.shortName}
                            </button>
                            <div className="text-xs text-[#646464]">{party.fullName}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 align-top">
                        <div className="text-xs font-medium text-[#202020]">{party.coalition}</div>
                        <div className={`text-[11px] font-mono mt-0.5 ${BLOC_TEXT_COLOR[party.bloc]}`}>
                          {BLOC_DISPLAY[party.bloc]} · {party.region}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 align-top text-right font-mono tabular-nums font-bold text-[#202020]">
                        {party.seats}
                      </td>
                      <td className="py-3.5 px-3 align-top text-xs text-[#3a3a3a] hidden md:table-cell">
                        {party.leader}
                      </td>
                      <td className="py-3.5 px-3 align-top text-xs text-[#575757] max-w-sm leading-relaxed hidden lg:table-cell">
                        {party.supportNote}
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 align-top text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSearchNewsForParty(party.searchTerm);
                          }}
                          className="inline-flex items-center gap-1 min-h-[32px] px-3 rounded-full border border-[#202020]/20 bg-white text-xs font-semibold text-[#202020] hover:border-[#202020] transition-colors whitespace-nowrap"
                        >
                          <span>Feed</span>
                          <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dark Pull-Quote Band: Key Independents & Vacant Constituencies */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        <div className="bg-[#202020] text-[#fcfcfc] rounded-[16px] p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="text-xs font-mono text-[#fcfcfc]/65">Confidence &amp; Supply Details</div>
            <h3 className="mt-1 text-xl font-bold tracking-[-0.02em]">
              Six Former-Bersatu Independents
            </h3>
            <p className="mt-1.5 text-xs text-[#fcfcfc]/75 leading-relaxed">
              Previously stripped of Bersatu membership after backing Prime Minister Anwar Ibrahim; reaffirmed support in December 2026.
            </p>

            <ul className="mt-4 divide-y divide-white/10 text-xs">
              {snapshot.formerBersatuIndependents.map((mp) => (
                <li key={mp.constituency} className="py-2.5 flex items-baseline justify-between gap-3">
                  <div>
                    <span className="font-semibold text-[#fcfcfc]">{mp.name}</span>
                    <span className="block text-[11px] text-[#fcfcfc]/65 mt-0.5">{mp.status}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#ff6a3d] whitespace-nowrap shrink-0">
                    {mp.constituency}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="bg-[#f3f0e8] border border-[#202020]/12 rounded-[16px] p-5 sm:p-6">
          <div className="text-xs font-mono text-[#646464]">Casual Vacancies · SPR</div>
          <h3 className="mt-1 text-xl font-bold tracking-[-0.02em] text-[#202020]">
            Four Vacant Dewan Rakyat Seats
          </h3>
          <p className="mt-1.5 text-xs text-[#575757] leading-relaxed">
            Election Commission announced no by-elections for these seats vacated during 2026.
          </p>

          <ul className="mt-4 divide-y divide-[#202020]/12 text-xs">
            {snapshot.vacantList.map((seat) => (
              <li key={seat.code} className="py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-[#202020]">
                    <span className="font-mono mr-1.5">{seat.code}</span>
                    {seat.constituency}
                  </div>
                  <div className="text-[#575757] mt-0.5">
                    {seat.formerMp} · {seat.note}
                  </div>
                </div>
                <span className="font-mono text-[11px] text-[#646464] whitespace-nowrap shrink-0">
                  {seat.vacatedDate}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Recent Realignments Timeline + Live Web-Search Verification */}
      <section className="bg-white border border-[#202020]/12 rounded-[16px] overflow-hidden">
        <div className="px-4 sm:px-6 py-4 bg-[#f3f0e8] border-b border-[#202020]/12 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-[#202020] tracking-[-0.015em]">
              2026 Parliamentary Realignments
            </h2>
            <p className="text-xs text-[#575757] mt-0.5">
              Chronological record attributed to public Malaysian reporting.
            </p>
          </div>
          {!HEADLINES_ONLY && (
          <button
            type="button"
            onClick={() => void handleCheckLiveUpdates()}
            disabled={isCheckingLive}
            className="inline-flex items-center gap-2 min-h-[38px] px-4 rounded-full bg-[#202020] text-[#fcfcfc] text-xs font-semibold hover:bg-black disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isCheckingLive ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isCheckingLive ? 'Checking…' : 'Check Live Updates'}</span>
          </button>
          )}
        </div>

        {(liveError || liveCheck) && (
          <div className="px-4 sm:px-6 py-4 bg-[#f9f7f3] border-b border-[#202020]/12 space-y-2.5 text-xs">
            {liveError ? (
              <p className="text-[#ea2804] font-medium">{liveError}</p>
            ) : (
              liveCheck && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#202020]">
                      Latest Web-Search Check
                    </span>
                    <span className="font-mono text-[#646464]">
                      Checked {new Date(liveCheck.checkedAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[#3a3a3a] leading-relaxed">{liveCheck.summary}</p>
                  {liveCheck.latestDevelopments.length > 0 && (
                    <ul className="space-y-1 text-[#3a3a3a] list-disc pl-4">
                      {liveCheck.latestDevelopments.map((d, i) => (
                        <li key={i}>
                          <span className="font-mono text-[#646464] mr-1.5">{d.date}:</span>
                          {d.note}
                        </li>
                      ))}
                    </ul>
                  )}
                  {liveCheck.citations.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
                      {liveCheck.citations.map((c, idx) => {
                        const safe = sanitizeHttpUrl(c.url);
                        if (!safe) return null;
                        return (
                          <a
                            key={idx}
                            href={safe}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#ea2804] font-medium hover:underline"
                          >
                            <span>{c.title}</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        );
                      })}
                    </div>
                  )}
                </>
              )
            )}
          </div>
        )}

        <div className="divide-y divide-[#202020]/10">
          {snapshot.recentShifts.map((shift, idx) => (
            <div key={idx} className="px-4 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-4">
              <div className="md:col-span-2 font-mono text-xs tabular-nums text-[#ea2804] font-medium">
                {shift.date}
              </div>
              <div className="md:col-span-7">
                <h3 className="text-sm font-semibold text-[#202020]">{shift.title}</h3>
                <p className="mt-1 text-xs text-[#3a3a3a] leading-relaxed">{shift.summary}</p>
              </div>
              <div className="md:col-span-3 md:text-right text-xs text-[#646464] font-mono">
                {shift.source}
              </div>
            </div>
          ))}
        </div>

        {/* Source Attribution Footer */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#f9f7f3] border-t border-[#202020]/10 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#646464]">
          <span className="font-mono">Sources:</span>
          {snapshot.sources.map((src) => {
            const safe = sanitizeHttpUrl(src.url);
            if (!safe) return null;
            return (
              <a
                key={src.label}
                href={safe}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#ea2804] transition-colors"
              >
                <span>{src.label}</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            );
          })}
        </div>
      </section>
    </div>
  );
};

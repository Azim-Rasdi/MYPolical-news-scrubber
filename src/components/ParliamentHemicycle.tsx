import React, { useMemo, useState } from 'react';
import type { ParliamentBloc, ParliamentPartySeat, ParliamentSnapshot } from '../types';

interface ParliamentHemicycleProps {
  snapshot: ParliamentSnapshot;
  colorMode: 'bloc' | 'party';
  onColorModeChange: (mode: 'bloc' | 'party') => void;
  selectedPartyId: string | null;
  activeBlocFilter: ParliamentBloc | 'all';
  onSelectParty: (party: ParliamentPartySeat | null) => void;
}

const ROW_COUNTS = [17, 20, 23, 26, 29, 32, 36, 39]; // Total = 222
const CENTER_X = 280;
const CENTER_Y = 258;
const INNER_RADIUS = 104;
const RADIUS_STEP = 19;

const BLOC_COLORS: Record<ParliamentBloc, string> = {
  government: '#ea2804',
  confidence_supply: '#2b9a66',
  opposition: '#202020',
  vacant: '#e5e1d8',
};

const BLOC_LABELS: Record<ParliamentBloc, string> = {
  government: 'Government',
  confidence_supply: 'Confidence & Supply',
  opposition: 'Opposition',
  vacant: 'Vacant',
};

interface SeatNode {
  index: number;
  x: number;
  y: number;
  angle: number;
  party: ParliamentPartySeat;
}

function buildSeatNodes(coalitions: ParliamentPartySeat[]): SeatNode[] {
  const coords: Array<{ x: number; y: number; angle: number }> = [];
  ROW_COUNTS.forEach((count, rowIdx) => {
    const r = INNER_RADIUS + rowIdx * RADIUS_STEP;
    for (let i = 0; i < count; i += 1) {
      // Distribute from PI (far left) to 0 (far right)
      const angle = count === 1 ? Math.PI / 2 : Math.PI - (i / (count - 1)) * Math.PI;
      const x = CENTER_X + r * Math.cos(angle);
      const y = CENTER_Y - r * Math.sin(angle);
      coords.push({ x, y, angle });
    }
  });

  // Sort left-to-right by angle descending so blocs form contiguous parliamentary wedges
  coords.sort((a, b) => b.angle - a.angle || a.y - b.y);

  const expanded: ParliamentPartySeat[] = [];
  for (const party of coalitions) {
    for (let i = 0; i < party.seats; i += 1) {
      expanded.push(party);
    }
  }

  return coords.map((pos, idx) => ({
    index: idx + 1,
    x: pos.x,
    y: pos.y,
    angle: pos.angle,
    party: expanded[idx] ?? coalitions[coalitions.length - 1],
  }));
}

export const ParliamentHemicycle: React.FC<ParliamentHemicycleProps> = ({
  snapshot,
  colorMode,
  onColorModeChange,
  selectedPartyId,
  activeBlocFilter,
  onSelectParty,
}) => {
  const [hoveredSeat, setHoveredSeat] = useState<SeatNode | null>(null);

  const seatNodes = useMemo(() => buildSeatNodes(snapshot.coalitions), [snapshot.coalitions]);

  const activeParty = useMemo(() => {
    if (hoveredSeat) return hoveredSeat.party;
    if (selectedPartyId) {
      return snapshot.coalitions.find((c) => c.id === selectedPartyId) ?? null;
    }
    return null;
  }, [hoveredSeat, selectedPartyId, snapshot.coalitions]);

  const govPct = (snapshot.governmentTotal / snapshot.totalSeats) * 100;
  const csaPct = (snapshot.confidenceAndSupplyTotal / snapshot.totalSeats) * 100;
  const oppPct = (snapshot.oppositionTotal / snapshot.totalSeats) * 100;
  const vacPct = (snapshot.vacantSeats / snapshot.totalSeats) * 100;
  const majorityFilledPct = (snapshot.simpleMajorityFilled / snapshot.totalSeats) * 100;
  const twoThirdsPct = (snapshot.twoThirdsMajority / snapshot.totalSeats) * 100;

  return (
    <section className="bg-white border border-[#202020]/12 rounded-[16px] overflow-hidden">
      {/* Header Row */}
      <div className="px-4 sm:px-6 py-4 bg-[#f3f0e8] border-b border-[#202020]/12 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-[#202020] tracking-[-0.015em]">
            Dewan Rakyat Seating Chamber
          </h2>
          <p className="text-xs text-[#575757] mt-0.5 font-mono tabular-nums">
            {snapshot.totalSeats} seats · {snapshot.filledSeats} filled · {snapshot.vacantSeats} vacant · Tap any seat or row to inspect
          </p>
        </div>

        <div
          className="inline-flex items-center p-0.5 bg-white border border-[#202020]/12 rounded-full gap-0.5"
          role="group"
          aria-label="Chart coloring mode"
        >
          <button
            type="button"
            onClick={() => onColorModeChange('bloc')}
            className={`min-h-[32px] px-3.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
              colorMode === 'bloc'
                ? 'bg-[#202020] text-[#fcfcfc]'
                : 'text-[#575757] hover:text-[#202020]'
            }`}
          >
            By Bloc
          </button>
          <button
            type="button"
            onClick={() => onColorModeChange('party')}
            className={`min-h-[32px] px-3.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
              colorMode === 'party'
                ? 'bg-[#202020] text-[#fcfcfc]'
                : 'text-[#575757] hover:text-[#202020]'
            }`}
          >
            By Party
          </button>
        </div>
      </div>

      {/* Hemicycle SVG Stage */}
      <div className="px-3 sm:px-6 pt-5 pb-4">
        <div className="w-full max-w-[680px] mx-auto relative">
          <svg
            viewBox="0 0 560 285"
            className="w-full h-auto block select-none"
            role="img"
            aria-label={`Dewan Rakyat hemicycle chart: ${snapshot.governmentTotal} Government, ${snapshot.confidenceAndSupplyTotal} Confidence and Supply, ${snapshot.oppositionTotal} Opposition, and ${snapshot.vacantSeats} Vacant seats`}
          >
            {/* Faint seating arc guides */}
            {[0, 7].map((rowIdx) => {
              const r = INNER_RADIUS + rowIdx * RADIUS_STEP;
              return (
                <path
                  key={rowIdx}
                  d={`M ${CENTER_X - r} ${CENTER_Y} A ${r} ${r} 0 0 1 ${CENTER_X + r} ${CENTER_Y}`}
                  fill="none"
                  stroke="#202020"
                  strokeOpacity="0.06"
                  strokeWidth="1"
                />
              );
            })}

            {/* Seat dots */}
            {seatNodes.map((node) => {
              const isVacant = node.party.bloc === 'vacant';
              const fill = colorMode === 'bloc' ? BLOC_COLORS[node.party.bloc] : node.party.color;
              const matchesParty = !selectedPartyId || selectedPartyId === node.party.id;
              const matchesBloc = activeBlocFilter === 'all' || activeBlocFilter === node.party.bloc;
              const isHovered = hoveredSeat?.party.id === node.party.id;
              const dimmed = (!matchesParty || !matchesBloc) && !isHovered;

              return (
                <circle
                  key={node.index}
                  cx={node.x}
                  cy={node.y}
                  r={isHovered ? 7.2 : 6.0}
                  fill={isVacant ? '#f9f7f3' : fill}
                  stroke={isVacant ? '#8d8d8d' : isHovered ? '#202020' : 'transparent'}
                  strokeWidth={isVacant ? 1.5 : 1.5}
                  strokeDasharray={isVacant ? '2.5 2' : undefined}
                  opacity={dimmed ? 0.16 : 1}
                  className="cursor-pointer transition-opacity duration-150 focus:outline-none"
                  tabIndex={0}
                  role="button"
                  aria-label={`${node.party.shortName} (${BLOC_LABELS[node.party.bloc]}): ${node.party.seats} seats`}
                  onMouseEnter={() => setHoveredSeat(node)}
                  onMouseLeave={() => setHoveredSeat(null)}
                  onFocus={() => setHoveredSeat(node)}
                  onBlur={() => setHoveredSeat(null)}
                  onClick={() =>
                    onSelectParty(selectedPartyId === node.party.id ? null : node.party)
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectParty(selectedPartyId === node.party.id ? null : node.party);
                    }
                  }}
                />
              );
            })}

            {/* Center chamber readout */}
            <text
              x={CENTER_X}
              y={CENTER_Y - 52}
              textAnchor="middle"
              fill="#646464"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
              letterSpacing="0.08em"
            >
              {activeParty ? BLOC_LABELS[activeParty.bloc].toUpperCase() : 'GOV + C&S ALIGNED'}
            </text>
            <text
              x={CENTER_X}
              y={CENTER_Y - 18}
              textAnchor="middle"
              fill="#202020"
              fontSize="38"
              fontWeight="700"
              fontFamily="Bricolage Grotesque, sans-serif"
            >
              {activeParty
                ? activeParty.seats
                : snapshot.governmentTotal + snapshot.confidenceAndSupplyTotal}
            </text>
            <text
              x={CENTER_X}
              y={CENTER_Y}
              textAnchor="middle"
              fill="#575757"
              fontSize="11"
              fontFamily="Inter, sans-serif"
              fontWeight="600"
            >
              {activeParty ? activeParty.shortName : `of ${snapshot.filledSeats} filled seats`}
            </text>
          </svg>
        </div>

        {/* Bloc Legend (inline unboxed text markers — clean and color-blind safe) */}
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-[#3a3a3a]">
          <span className="inline-flex items-center gap-2 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#ea2804] shrink-0" aria-hidden="true" />
            <span>Government</span>
            <span className="font-mono tabular-nums text-[#646464]">{snapshot.governmentTotal}</span>
          </span>
          <span className="inline-flex items-center gap-2 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2b9a66] shrink-0" aria-hidden="true" />
            <span>Confidence &amp; Supply</span>
            <span className="font-mono tabular-nums text-[#646464]">{snapshot.confidenceAndSupplyTotal}</span>
          </span>
          <span className="inline-flex items-center gap-2 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#202020] shrink-0" aria-hidden="true" />
            <span>Opposition</span>
            <span className="font-mono tabular-nums text-[#646464]">{snapshot.oppositionTotal}</span>
          </span>
          <span className="inline-flex items-center gap-2 font-medium">
            <span
              className="w-2.5 h-2.5 rounded-full bg-[#f9f7f3] border border-dashed border-[#8d8d8d] shrink-0"
              aria-hidden="true"
            />
            <span>Vacant</span>
            <span className="font-mono tabular-nums text-[#646464]">{snapshot.vacantSeats}</span>
          </span>
        </div>

        {/* Majority Threshold Bar */}
        <div className="mt-6 pt-5 border-t border-[#202020]/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#202020]">Majority &amp; Constitutional Thresholds</span>
            <span className="font-mono tabular-nums text-[#575757]">
              Simple (218 active): {snapshot.simpleMajorityFilled} · Full house: {snapshot.simpleMajorityFull} · Two-thirds: {snapshot.twoThirdsMajority}
            </span>
          </div>

          <div className="relative h-6 rounded-full bg-[#f3f0e8] overflow-visible flex items-stretch">
            <div
              className="h-full bg-[#ea2804] rounded-l-full transition-opacity"
              style={{ width: `${govPct}%` }}
              title={`Government: ${snapshot.governmentTotal}`}
            />
            <div
              className="h-full bg-[#2b9a66]"
              style={{ width: `${csaPct}%` }}
              title={`Confidence & Supply: ${snapshot.confidenceAndSupplyTotal}`}
            />
            <div
              className="h-full bg-[#202020]"
              style={{ width: `${oppPct}%` }}
              title={`Opposition: ${snapshot.oppositionTotal}`}
            />
            <div
              className="h-full bg-[#e5e1d8] rounded-r-full border-l border-dashed border-[#8d8d8d]"
              style={{ width: `${vacPct}%` }}
              title={`Vacant: ${snapshot.vacantSeats}`}
            />

            {/* Simple majority (110 of 218 filled) marker */}
            <div
              className="absolute -top-1.5 -bottom-1.5 w-[2px] bg-[#202020] pointer-events-none"
              style={{ left: `${majorityFilledPct}%` }}
              aria-hidden="true"
            />
            {/* Two-thirds (148) marker */}
            <div
              className="absolute -top-1.5 -bottom-1.5 w-[2px] border-l-2 border-dashed border-[#202020]/70 pointer-events-none"
              style={{ left: `${twoThirdsPct}%` }}
              aria-hidden="true"
            />
          </div>

          <div className="relative h-4 text-[10px] font-mono tabular-nums text-[#575757]">
            <span className="absolute left-0 top-0">0</span>
            <span
              className="absolute top-0 -translate-x-1/2 font-semibold text-[#202020] whitespace-nowrap"
              style={{ left: `${majorityFilledPct}%` }}
            >
              110 Simple
            </span>
            <span
              className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
              style={{ left: `${twoThirdsPct}%` }}
            >
              148 (2/3)
            </span>
            <span className="absolute right-0 top-0">222</span>
          </div>
        </div>
      </div>
    </section>
  );
};

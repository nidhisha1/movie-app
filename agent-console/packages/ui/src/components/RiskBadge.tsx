import type { RiskTier } from '../protocol';

export function RiskBadge({ risk }: { risk: RiskTier }) {
  return <span className={`acx-badge acx-risk-${risk}`}>{risk}</span>;
}

// Flat bars only: no gradients, no entry animation.
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export const PINE = '#228B54';
export const RUST = '#C0382A';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--ink)', fontSize: 13 };

export function Bars({
  data,
  x,
  y,
  name,
  colour = PINE,
  height = 224,
  horizontal
}: {
  data: Record<string, string | number>[];
  x: string;
  y: string;
  name: string;
  colour?: string;
  height?: number;
  horizontal?: boolean;
}) {
  const category = { dataKey: x, tick: { fill: 'var(--muted)', fontSize: 12 }, stroke: 'var(--line)', tickLine: false };
  const value = { allowDecimals: false, tick: { fill: 'var(--muted)', fontSize: 12 }, stroke: 'var(--line)', tickLine: false };
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="var(--line)" vertical={Boolean(horizontal)} horizontal={!horizontal} />
        {horizontal ? <XAxis type="number" {...value} /> : <XAxis {...category} />}
        {horizontal ? <YAxis type="category" width={128} interval={0} {...category} /> : <YAxis width={32} {...value} />}
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--stone)' }} />
        <Bar dataKey={y} name={name} fill={colour} radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

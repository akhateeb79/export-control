const labels = ['Management', 'Risk analysis', 'Organisation', 'People', 'Workflow', 'Records', 'Training', 'Audit', 'Security'];

function point(index, value, radius, center = 120) {
  const angle = -Math.PI / 2 + (index * Math.PI * 2) / labels.length;
  const distance = radius * Math.max(0, Math.min(100, Number(value || 0))) / 100;
  return [center + Math.cos(angle) * distance, center + Math.sin(angle) * distance];
}

function polygon(values, radius = 86) {
  return values.map((value, index) => point(index, value, radius).join(',')).join(' ');
}

export default function RadarChart({ values = [], previous = [], size = 300 }) {
  const normalized = Array.from({ length: 9 }, (_, index) => Number(values[index] || 0));
  const previousValues = previous.length ? Array.from({ length: 9 }, (_, index) => Number(previous[index] || 0)) : [];
  const average = normalized.reduce((sum, value) => sum + value, 0) / normalized.length;
  const color = average >= 80 ? '#2dd4bf' : average >= 60 ? '#fbbf24' : '#fb7185';
  return <div className="radar-wrap"><svg viewBox="0 0 240 240" width={size} height={size} role="img" aria-label="BAFA ICP criteria radar chart"><polygon points={polygon(Array(9).fill(100))} fill="none" stroke="rgba(148,163,184,.2)" /><polygon points={polygon(Array(9).fill(66))} fill="none" stroke="rgba(148,163,184,.13)" /><polygon points={polygon(Array(9).fill(33))} fill="none" stroke="rgba(148,163,184,.1)" />{normalized.map((_, index) => { const end = point(index, 100, 86); return <line key={index} x1="120" y1="120" x2={end[0]} y2={end[1]} stroke="rgba(148,163,184,.16)" />; })}{previousValues.length > 0 && <polygon points={polygon(previousValues)} fill="rgba(148,163,184,.12)" stroke="#94a3b8" strokeDasharray="4 4" strokeWidth="1.5" /> }<polygon points={polygon(normalized)} fill={`${color}33`} stroke={color} strokeWidth="2" />{normalized.map((value, index) => { const [x, y] = point(index, value, 86); return <circle key={index} cx={x} cy={y} r="3" fill={color} />; })}{labels.map((label, index) => { const [x, y] = point(index, 112); return <text key={label} x={x} y={y} textAnchor={x < 110 ? 'end' : x > 130 ? 'start' : 'middle'} dominantBaseline={y < 115 ? 'auto' : 'hanging'} className="radar-label">{label}</text>; })}</svg></div>;
}
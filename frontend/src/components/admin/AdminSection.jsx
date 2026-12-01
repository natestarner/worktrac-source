import Skeleton from '../shared/Skeleton';

// The admin portal's section heading and number tiles, shared by Overview, Pages and Errors so the
// three read as one portal.

const cardStyle = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 16,
  padding: '16px 18px',
};

const labelStyle = {
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--color-muted)',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  marginBottom: 8,
};

const tileGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
  gap: 10,
};

export function AdminSection({ title, note, children }) {
  return (
    <section aria-label={title}>
      <h2 style={{ fontSize: 15, fontWeight: 800, margin: '0 0 4px' }}>{title}</h2>
      {note ? <p style={{ fontSize: 13, color: 'var(--color-muted)', margin: '0 0 8px' }}>{note}</p> : null}
      <div style={{ marginTop: note ? 0 : 8 }}>{children}</div>
    </section>
  );
}

export function StatTiles({ tiles }) {
  return (
    <div style={tileGridStyle}>
      {tiles.map((tile) => (
        <div key={tile.label} style={cardStyle}>
          <div style={labelStyle}>{tile.label}</div>
          <div style={{ fontSize: 24, fontWeight: 800 }}>{tile.value}</div>
        </div>
      ))}
    </div>
  );
}

export function StatTilesSkeleton({ count = 6 }) {
  return (
    <div style={tileGridStyle}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} style={cardStyle}>
          <Skeleton width={100} height={12} style={{ marginBottom: 10 }} />
          <Skeleton width={60} height={22} />
        </div>
      ))}
    </div>
  );
}

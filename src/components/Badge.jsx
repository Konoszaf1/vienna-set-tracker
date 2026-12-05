export default function Badge({ children, color = "#a5b4fc", bg }) {
  return (
    <span style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 4,
      padding: "2px 8px",
      borderRadius: 999,
      fontSize: 11,
      fontWeight: 600,
      letterSpacing: "0.01em",
      lineHeight: 1.4,
      color,
      backgroundColor: bg || color + "18",
      border: `1px solid ${color}36`,
      whiteSpace: "nowrap",
    }}>
      {children}
    </span>
  );
}

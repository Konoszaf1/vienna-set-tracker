import styles from './StarRating.module.css';

export default function StarRating({ rating, size = 13 }) {
  if (rating === null || rating === undefined) {
    return <span style={{ color: "#a1a1aa", fontSize: size - 1 }}>N/A</span>;
  }
  const full = Math.floor(rating);
  const half = rating % 1 >= 0.3;
  return (
    <span className={styles.container} aria-label={`${rating.toFixed(1)} out of 5 stars`}>
      {[...Array(5)].map((_, i) => (
        <span
          key={i}
          aria-hidden="true"
          style={{ fontSize: size, color: i < full || (i === full && half) ? "#fbbf24" : "#3f3f46" }}
        >
          {i < full || (i === full && half) ? "★" : "☆"}
        </span>
      ))}
      <span style={{ color: "#d4d4d8", fontSize: size - 1, marginLeft: 5, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
        {rating.toFixed(1)}
      </span>
    </span>
  );
}

export const metadata = { title: "Not available in your region — COUR" };

// Shown (via middleware rewrite) to visitors from a blocked country. Static, no app
// chrome, no wallet. Intentionally plain and honest — availability is a legal matter.
export default function Blocked() {
  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: "center",
        padding: "24px",
        fontFamily: "var(--sans, system-ui, sans-serif)",
        background: "var(--bg, #0a0f0c)",
        color: "var(--text, #e8f0ea)",
      }}
    >
      <div style={{ maxWidth: 440, textAlign: "center" }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 12 }}>
          COUR isn&apos;t available in your region
        </h1>
        <p style={{ fontSize: 15, lineHeight: 1.6, color: "var(--muted, #9fb0a6)" }}>
          Access to COUR is restricted where you are. Tokenized stock products and some
          features are not offered in every country. If you believe this is a mistake,
          please check back later.
        </p>
        <p style={{ fontSize: 12, marginTop: 20, color: "var(--muted-2, #7c8a81)" }}>
          courdotfun@gmail.com
        </p>
      </div>
    </main>
  );
}

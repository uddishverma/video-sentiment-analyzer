"use client";

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "sans-serif", padding: "3rem", background: "#0c1018", color: "#edf5ff" }}>
        <h1>Unable to load your workspace</h1>
        <p>Please try again. Your saved analyses remain in your workspace.</p>
        <button onClick={retry}>Try again</button>
      </body>
    </html>
  );
}

"use client";
import { useEffect, useState } from "react";
import { Session, api } from "@/components/session";
function Dashboard() {
  const [items, setItems] = useState<any[]>([]),
    [mode, setMode] = useState("demo"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [filter, setFilter] = useState("");
  async function refresh() {
    const d = await api("/analyses");
    setItems(d.items);
    setMode(d.mode);
  }
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);
  async function analyze(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/analyses", {
        method: "POST",
        body: new FormData(e.currentTarget),
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  const complete = items.filter((x) => x.status === "complete");
  const positive = complete.filter(
    (x) => x.result?.text?.label === "positive",
  ).length;
  return (
    <>
      <section id="overview" className="hero">
        <p className="eyebrow">Video intelligence, with context</p>
        <h1>
          See the sentiment.
          <br />
          Understand the story.
        </h1>
        <p>
          Bring text, speech and visual signals into one reviewable workspace.
          Every result tells you where it came from.
        </p>
      </section>
      <div className="stats">
        <div className="stat">
          <span>Completed analyses</span>
          <strong>{complete.length}</strong>
        </div>
        <div className="stat">
          <span>Positive text signals</span>
          <strong>{positive}</strong>
        </div>
        <div className="stat">
          <span>Monthly allowance</span>
          <strong>
            50 <small>analyses</small>
          </strong>
        </div>
      </div>
      <div className="grid">
        <div>
          <section className="card" id="create">
            <div className="row">
              <h2>New analysis</h2>
              <span className="tag">{mode}</span>
            </div>
            <form onSubmit={analyze}>
              <label>
                Project title
                <input
                  name="title"
                  placeholder="Customer interview · November"
                  required
                  maxLength={120}
                />
              </label>
              <label>
                Video file
                <input
                  name="video"
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  required={mode !== "demo"}
                />
              </label>
              <small>
                MP4, WebM or MOV · up to 20 MB · source files removed after
                processing
              </small>
              <p />
              <label>
                Transcript
                <textarea
                  name="transcript"
                  placeholder="Paste the spoken words here…"
                  maxLength={20000}
                  required={mode === "demo"}
                />
              </label>
              <div className="notice">
                {mode === "demo"
                  ? "Demo uses a transparent text keyword heuristic. Video pixels and audio are not analyzed; those channels stay unavailable."
                  : "Model mode extracts speech and samples frames. Outputs are estimates, not facts about a person’s emotions."}
              </div>
              <button disabled={busy}>
                {busy ? "Analyzing…" : "Analyze video"}
              </button>
            </form>
            {error && (
              <p role="alert" className="notice error">
                {error}
              </p>
            )}
          </section>
          <section className="card" id="guide">
            <h2>Three signals. One view.</h2>
            <p>
              <b>Text</b>
              <br />
              <span className="muted">
                Sentiment from the supplied or transcribed words.
              </span>
            </p>
            <p>
              <b>Audio</b>
              <br />
              <span className="muted">
                Speech transcription followed by text sentiment, not vocal
                emotion recognition.
              </span>
            </p>
            <p>
              <b>Visual</b>
              <br />
              <span className="muted">
                Frame-level scene associations from CLIP. Not a psychological
                assessment.
              </span>
            </p>
            <small>
              To connect real inference, follow the worker and AWS setup in
              README.md. No cloud resources are created automatically.
            </small>
          </section>
        </div>
        <section className="card" id="activity">
          <div className="row">
            <h2>Analysis library</h2>
            <button
              className="secondary"
              onClick={() => refresh().catch((e) => setError(e.message))}
            >
              Refresh
            </button>
          </div>
          <label>
            Search analyses
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Find a project…"
            />
          </label>
          {!items.length && (
            <div className="empty">
              Your first insight starts here.
              <br />
              Add a transcript to begin.
            </div>
          )}
          {items
            .filter((x) => x.title.toLowerCase().includes(filter.toLowerCase()))
            .map((item) => (
              <article key={item.id} className="entry">
                <div className="row">
                  <h3>{item.title}</h3>
                  <span className="tag">{item.status}</span>
                </div>
                <small>
                  {new Date(item.createdAt).toLocaleString()} · {item.elapsedMs}{" "}
                  ms measured server time
                </small>
                {item.result && (
                  <>
                    <p />
                    <span className="tag">Source: {item.result.source}</span>
                    {["text", "audio", "visual"].map((k) => (
                      <div key={k}>
                        <p className="row">
                          <b>{k}</b>
                          <span>
                            {item.result[k]?.label || "Not available"}
                          </span>
                        </p>
                        {item.result[k] && (
                          <>
                            <div className="bar">
                              <i
                                style={{
                                  width: `${item.result[k].score * 100}%`,
                                }}
                              />
                            </div>
                            <small>{item.result[k].detail}</small>
                          </>
                        )}
                      </div>
                    ))}
                    <details>
                      <summary>Transcript & export</summary>
                      <p>{item.result.transcript}</p>
                      <button
                        className="secondary"
                        onClick={() => {
                          const url = URL.createObjectURL(
                            new Blob([JSON.stringify(item, null, 2)], {
                              type: "application/json",
                            }),
                          );
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = `analysis-${item.id}.json`;
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                      >
                        Download JSON
                      </button>
                    </details>
                  </>
                )}
                {item.error && <p className="notice error">{item.error}</p>}
                <p />
                <button
                  className="secondary"
                  disabled={item.status === "processing"}
                  onClick={async () => {
                    if (!confirm("Delete this analysis permanently?")) return;
                    try {
                      await api("/analyses/" + item.id, { method: "DELETE" });
                      await refresh();
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  Delete analysis
                </button>
              </article>
            ))}
        </section>
      </div>
    </>
  );
}
export default function Page() {
  return (
    <Session title="Frame / Sense" icon="◈">
      <Dashboard />
    </Session>
  );
}

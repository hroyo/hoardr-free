import RaccoonMachine from "../../../components/machine/RaccoonMachine";
import "../marketing.css";

export const metadata = {
  title: "hoardr (v1) — 94 scanned · 3 worth your time",
  description: "free stuff you didn't know you absolutely needed."
};

export default function LandingPageV1() {
  return (
    <main className="mkt">
      <nav className="mkt-nav">
        <span className="mkt-wordmark">hoardr</span>
        <a className="mkt-pill" href="#get-the-app">get the app</a>
      </nav>

      <header className="mkt-hero">
        <h1 className="mkt-headline">
          free stuff you didn&rsquo;t know you <em>absolutely needed.</em>
        </h1>
        <form className="mkt-waitlist mkt-waitlist-hero" action="#" id="get-the-app">
          <input
            className="mkt-input"
            type="email"
            placeholder="you@example.com"
            aria-label="email for the waitlist"
          />
          <button className="mkt-pill mkt-pill-strong" type="submit">join the waitlist</button>
        </form>
      </header>

      <section className="mkt-stage">
        <RaccoonMachine />
      </section>
    </main>
  );
}
